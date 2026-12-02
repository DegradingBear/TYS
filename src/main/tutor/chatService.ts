import { ipcMain, type WebContents } from 'electron'
import { API_MODEL, type ChatEvent, type ChatRequest, type ChatSendResult } from '../../shared/chat'
import { getDb } from '../db'
import * as repo from '../db/repo'
import { findClaudeExecutable, getApiKey, getSettingsView } from '../settings'
import { streamFromApi } from './apiProvider'
import { streamFromClaudeCode } from './claudeCodeProvider'
import { buildTutorSystemPrompt } from './prompt'

const MAX_MESSAGE_CHARS = 100_000
const active = new Map<string, AbortController>()

/**
 * Tutor chat over IPC. Conversations live in the database: the renderer sends only the
 * new message, and the history, lesson and goal are loaded here.
 */
export function registerChatIpc(): void {
  ipcMain.handle('chat:send', async (e, req: ChatRequest): Promise<ChatSendResult> => {
    validate(req)
    const db = getDb()
    const lesson = repo.getLesson(db, req.lessonId)
    if (!lesson?.contentMarkdown) throw new Error('This lesson has no content yet.')

    let chatId = req.chatId
    if (chatId) {
      const chat = repo.getChat(db, chatId)
      if (!chat || chat.lessonId !== req.lessonId) throw new Error('Conversation not found.')
    } else {
      if (req.text === null) throw new Error('Nothing to send.')
      chatId = repo.createChat(db, req.lessonId, req.text)
    }
    if (req.text !== null) repo.appendMessage(db, chatId, { role: 'user', content: req.text })

    const controller = new AbortController()
    active.set(req.requestId, controller)
    void run(e.sender, req.requestId, chatId, controller).finally(() =>
      active.delete(req.requestId)
    )
    return { chatId }
  })

  ipcMain.handle('chat:cancel', (_e, requestId: string) => {
    active.get(requestId)?.abort()
  })
}

async function run(
  sender: WebContents,
  requestId: string,
  chatId: string,
  controller: AbortController
): Promise<void> {
  const emit = (ev: ChatEvent): void => {
    if (!sender.isDestroyed()) sender.send('chat:event', ev)
  }
  const db = getDb()
  let reply = ''

  try {
    const chat = repo.getChat(db, chatId)!
    const lesson = repo.getLesson(db, chat.lessonId)!
    const goal = repo.getGoal(db, lesson.goalId)!
    const history = repo
      .getChatMessages(db, chatId)
      .filter((m) => m.content.trim())
      .map(({ role, content }) => ({ role, content }))
    if (history[history.length - 1]?.role !== 'user') {
      throw new Error('Nothing to reply to.')
    }

    const system = buildTutorSystemPrompt({
      goal: { title: goal.title, description: goal.description },
      outline: goal.lessons.map((l) => ({ title: l.title, current: l.id === lesson.id })),
      lesson: { title: lesson.title, markdown: lesson.contentMarkdown ?? '' },
      learnerProfile: repo.getLearnerProfile(db),
      materials: repo.getMaterialTexts(db, goal.id)
    })
    const call = {
      system,
      history,
      signal: controller.signal,
      onText: (text: string) => {
        reply += text
        emit({ requestId, type: 'delta', text })
      }
    }

    const { provider } = await getSettingsView()
    if (provider === 'claude-code') {
      // Resume the session only if it has seen every message except the new one.
      const resumable =
        chat.claudeSessionId && chat.claudeSessionMessages === history.length - 1
          ? chat.claudeSessionId
          : undefined
      const { sessionId } = await streamFromClaudeCode({
        ...call,
        sessionId: resumable,
        claudePath: await findClaudeExecutable()
      })
      repo.appendMessage(db, chatId, { role: 'assistant', content: reply, provider })
      repo.setChatClaudeSession(db, chatId, sessionId ?? null, history.length + 1)
    } else {
      await streamFromApi({ ...call, apiKey: getApiKey() })
      repo.appendMessage(db, chatId, {
        role: 'assistant',
        content: reply,
        provider,
        model: API_MODEL
      })
    }
    emit({ requestId, type: 'done' })
  } catch (err) {
    if (controller.signal.aborted) {
      // Keep whatever arrived before the stop. A Claude Code session cut off mid-reply
      // can't be trusted to match what we stored, so start a fresh one next time.
      if (reply.trim()) {
        const { provider } = await getSettingsView()
        repo.appendMessage(db, chatId, { role: 'assistant', content: reply, provider })
      }
      repo.setChatClaudeSession(db, chatId, null, 0)
      emit({ requestId, type: 'done' })
      return
    }
    console.error('[chat]', err)
    emit({ requestId, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}

/** The renderer shows untrusted content, so check the request shape before using it. */
function validate(req: ChatRequest): void {
  const ok =
    req &&
    typeof req.requestId === 'string' &&
    typeof req.lessonId === 'string' &&
    (req.chatId === null || typeof req.chatId === 'string') &&
    (req.text === null ||
      (typeof req.text === 'string' && req.text.trim() && req.text.length <= MAX_MESSAGE_CHARS))
  if (!ok) throw new Error('Invalid chat request')
}

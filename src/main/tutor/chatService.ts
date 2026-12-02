import { ipcMain, type WebContents } from 'electron'
import { API_MODEL, type ChatEvent, type ChatRequest, type ChatSendResult } from '../../shared/chat'
import { runAgent } from '../agent/runAgent'
import { getDb } from '../db'
import * as repo from '../db/repo'
import { materialsAgentTools, materialsNote } from '../materials/agentTools'
import { renderPrompt } from '../prompts'
import { getSettingsView } from '../settings'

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

/** The tutor's system prompt (prompts/tutor/system.md). Stable across turns for caching. */
export function buildTutorSystemPrompt(lessonId: string): string {
  const db = getDb()
  const lesson = repo.getLesson(db, lessonId)!
  const goal = repo.getGoal(db, lesson.goalId)!
  const profile = repo.getLearnerProfile(db).trim()
  return renderPrompt('tutor/system.md', {
    learner_profile: profile ? `<learner_profile>\n${profile}\n</learner_profile>` : '',
    goal_title: goal.title,
    goal_description: goal.description,
    outline: goal.lessons
      .map((l, i) => `${l.id === lesson.id ? '→' : ' '} ${i + 1}. ${l.title}`)
      .join('\n'),
    lesson_title: lesson.title,
    lesson_markdown: lesson.contentMarkdown ?? '',
    materials_note: materialsNote(goal.materials.length)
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
  const { provider } = await getSettingsView()

  try {
    const chat = repo.getChat(db, chatId)!
    const lesson = repo.getLesson(db, chat.lessonId)!
    const history = repo
      .getChatMessages(db, chatId)
      .filter((m) => m.content.trim())
      .map(({ role, content }) => ({ role, content }))
    if (history[history.length - 1]?.role !== 'user') throw new Error('Nothing to reply to.')

    // Resume the Claude Code session only if it has seen every message except the new one.
    const resumeId =
      chat.claudeSessionId && chat.claudeSessionMessages === history.length - 1
        ? chat.claudeSessionId
        : undefined

    const result = await runAgent({
      provider,
      system: buildTutorSystemPrompt(lesson.id),
      history,
      tools: materialsAgentTools(db, lesson.goalId),
      web: false,
      // Tutor chat doesn't need deep reasoning on every turn; medium keeps replies quick.
      effort: 'medium',
      maxSteps: 12,
      signal: controller.signal,
      onText: (text) => {
        reply += text
        emit({ requestId, type: 'delta', text })
      },
      claudeSession: { resumeId, persist: true }
    })
    repo.appendMessage(db, chatId, {
      role: 'assistant',
      content: reply,
      provider,
      model: provider === 'api' ? API_MODEL : undefined
    })
    if (provider === 'claude-code') {
      repo.setChatClaudeSession(db, chatId, result.sessionId ?? null, history.length + 1)
    }
    emit({ requestId, type: 'done' })
  } catch (err) {
    if (controller.signal.aborted) {
      // Keep whatever arrived before the stop. A Claude Code session cut off mid-reply
      // can't be trusted to match what we stored, so start a fresh one next time.
      if (reply.trim())
        repo.appendMessage(db, chatId, { role: 'assistant', content: reply, provider })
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

import { z } from 'zod'
import { API_MODEL, type ChatEvent, type ChatSendResult } from '../../shared/chat'
import { runAgent } from '../agent/runAgent'
import { getDb } from '../db'
import * as repo from '../db/repo'
import { handle, Id } from '../ipc'
import { materialsAgentTools, materialsNote } from '../materials/agentTools'
import { renderPrompt } from '../prompts'
import { getSettingsView } from '../settings'
import { providerForGoal } from '../testMode'

const MAX_MESSAGE_CHARS = 100_000
/** Appended to a reply that hit the output limit, so the learner knows it's incomplete. */
const TRUNCATED_NOTE = '\n\n*(This reply was cut off because it got too long. Ask me to continue.)*'

const ChatRequestSchema = z.object({
  requestId: Id,
  lessonId: Id,
  chatId: Id.nullable(),
  text: z.string().trim().min(1).max(MAX_MESSAGE_CHARS).nullable()
})

const active = new Map<string, AbortController>()

/**
 * Tutor chat over IPC. Conversations live in the database: the renderer sends only the
 * new message, and the history, lesson and goal are loaded here.
 */
export function registerChatIpc(): void {
  handle('chat:send', z.tuple([ChatRequestSchema]), ([req], e): ChatSendResult => {
    const db = getDb()
    const lesson = repo.getLesson(db, req.lessonId)
    if (!lesson?.contentMarkdown) throw new Error('This lesson has no content yet.')

    let chatId = req.chatId
    if (chatId) {
      if (repo.getChat(db, chatId)?.lessonId !== req.lessonId) {
        throw new Error('Conversation not found.')
      }
    } else {
      if (req.text === null) throw new Error('Nothing to send.')
      chatId = repo.createChat(db, req.lessonId, req.text)
    }
    if (req.text !== null) repo.appendMessage(db, chatId, { role: 'user', content: req.text })

    const controller = new AbortController()
    active.set(req.requestId, controller)
    const emit = (ev: ChatEvent): void => {
      if (!e.sender.isDestroyed()) e.sender.send('chat:event', ev)
    }
    void replyToChat(chatId, req.requestId, controller.signal, emit).finally(() =>
      active.delete(req.requestId)
    )
    return { chatId }
  })

  handle('chat:cancel', z.tuple([Id]), ([requestId]) => {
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
    materials_note: materialsNote(repo.countMaterials(db, goal.id))
  })
}

/**
 * Runs the tutor on a chat whose last message is the learner's, streaming the reply
 * through `emit` and saving it (or, if stopped, whatever arrived) when it ends.
 */
async function replyToChat(
  chatId: string,
  requestId: string,
  signal: AbortSignal,
  emit: (ev: ChatEvent) => void
): Promise<void> {
  const db = getDb()
  const goalId = repo.getLesson(db, repo.getChat(db, chatId)?.lessonId ?? '')?.goalId
  const provider = goalId ? await providerForGoal(db, goalId) : (await getSettingsView()).provider
  let reply = ''
  const save = (content: string): void => {
    repo.appendMessage(db, chatId, {
      role: 'assistant',
      content,
      provider,
      model: provider === 'api' ? API_MODEL : undefined
    })
  }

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

    const ask = (resume: string | undefined): ReturnType<typeof runAgent> =>
      runAgent({
        provider,
        task: 'tutor',
        system: buildTutorSystemPrompt(lesson.id),
        history,
        tools: materialsAgentTools(db, lesson.goalId),
        web: false,
        // Tutor chat doesn't need deep reasoning on every turn; medium keeps replies quick.
        effort: 'medium',
        maxSteps: 12,
        signal,
        onText: (text) => {
          reply += text
          emit({ requestId, type: 'delta', text })
        },
        onStepReset: (discarded) => {
          reply = reply.slice(0, reply.length - discarded.length)
          emit({ requestId, type: 'reset', length: discarded.length })
        },
        claudeSession: { resumeId: resume, persist: true }
      })
    let result: Awaited<ReturnType<typeof runAgent>>
    try {
      result = await ask(resumeId)
    } catch (err) {
      // A saved Claude Code session can go missing (its store was cleared, or the app's data
      // folder moved). If resuming failed before any reply, start a fresh session from the
      // full transcript instead of failing on every retry.
      if (!resumeId || signal.aborted || reply) throw err
      console.warn('[chat] resume failed, starting a fresh session:', err)
      result = await ask(undefined)
    }
    if (result.truncated) {
      reply += TRUNCATED_NOTE
      emit({ requestId, type: 'delta', text: TRUNCATED_NOTE })
    }
    save(reply)
    if (provider === 'claude-code') {
      repo.setChatClaudeSession(db, chatId, result.sessionId ?? null, history.length + 1)
    }
    emit({ requestId, type: 'done' })
  } catch (err) {
    if (signal.aborted) {
      // Keep whatever arrived before the stop. A Claude Code session cut off mid-reply
      // can't be trusted to match what we stored, so start a fresh one next time.
      if (reply.trim()) save(reply)
      repo.setChatClaudeSession(db, chatId, null, 0)
      emit({ requestId, type: 'done' })
      return
    }
    console.error('[chat]', err)
    emit({ requestId, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}

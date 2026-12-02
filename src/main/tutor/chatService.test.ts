import { resolve } from 'path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatEvent } from '../../shared/chat'
import type { RunAgentOptions, RunAgentResult } from '../agent/types'
import { openDatabase, type Db } from '../db/client'
import { listOutline } from '../db/lessonRepo'
import * as plan from '../db/planRepo'
import * as repo from '../db/repo'
import { setPromptsRoot } from '../prompts'

type RunAgent = (o: RunAgentOptions) => Promise<RunAgentResult>
const state = vi.hoisted(() => ({
  db: null as Db | null,
  handlers: new Map<string, (args: unknown[], e: unknown) => unknown>(),
  runAgent: vi.fn<RunAgent>()
}))
vi.mock('../db', () => ({ getDb: () => state.db }))
vi.mock('../ipc', async (orig) => ({
  ...(await orig<typeof import('../ipc')>()),
  handle: (channel: string, _schema: unknown, fn: (args: unknown[], e: unknown) => unknown) =>
    state.handlers.set(channel, fn)
}))
vi.mock('../agent/runAgent', () => ({
  runAgent: (opts: RunAgentOptions) => state.runAgent(opts)
}))
vi.mock('../testMode', () => ({ providerForGoal: async () => 'claude-code' }))
vi.mock('../materials/pdfInWorker', () => ({ extractPdfInWorker: vi.fn() }))

const { registerChatIpc } = await import('./chatService')

beforeAll(() => {
  setPromptsRoot(resolve(__dirname, '../../../prompts'))
  registerChatIpc()
})

function seed(db: Db): string {
  const goalId = plan.createGoalFromPrompt(db, 'Learn sets', 'Q?')
  plan.setPlanDraft(db, goalId, [
    {
      title: 'Sets',
      goal: 'g',
      prerequisites: [],
      topics: [],
      objectives: [],
      materials: [],
      sources: []
    }
  ])
  plan.acceptPlan(db, goalId)
  const lessonId = listOutline(db, goalId)[0].id
  repo.setLessonContent(db, lessonId, '# Sets', 'test')
  return lessonId
}

/** Sends a message and resolves with the events once the reply is done (or failed). */
function send(lessonId: string, chatId: string | null, text: string): Promise<ChatEvent[]> {
  return new Promise((done) => {
    const events: ChatEvent[] = []
    const sender = {
      isDestroyed: () => false,
      send: (_c: string, ev: ChatEvent) => {
        events.push(ev)
        if (ev.type === 'done' || ev.type === 'error') done(events)
      }
    }
    state.handlers.get('chat:send')!([{ requestId: crypto.randomUUID(), lessonId, chatId, text }], {
      sender
    })
  })
}

describe('tutor chat with Claude Code sessions', () => {
  let db: Db
  let lessonId: string
  beforeEach(() => {
    state.runAgent.mockReset()
    db = openDatabase(':memory:', resolve(__dirname, '../../../drizzle'))
    state.db = db
    lessonId = seed(db)
  })

  it('starts a fresh session when resuming the saved one fails', async () => {
    const calls: (string | undefined)[] = []
    state.runAgent.mockImplementation(async (o) => {
      const resume = o.claudeSession?.resumeId
      calls.push(resume)
      if (resume === 'gone') throw new Error('No conversation found with session ID: gone')
      o.onText('Answer.')
      return { endedByTool: false, truncated: false, sessionId: 'fresh' }
    })
    const chatId = repo.createChat(db, lessonId, 'First')
    repo.appendMessage(db, chatId, { role: 'user', content: 'First' })
    repo.appendMessage(db, chatId, { role: 'assistant', content: 'Reply' })
    repo.setChatClaudeSession(db, chatId, 'gone', 2)

    const events = await send(lessonId, chatId, 'Second')
    expect(events.at(-1)?.type).toBe('done')
    expect(calls).toEqual(['gone', undefined])
    expect(repo.getChat(db, chatId)?.claudeSessionId).toBe('fresh')
    expect(repo.getChatMessages(db, chatId).at(-1)?.content).toBe('Answer.')
  })

  it('reports the error if the resumed turn had already replied', async () => {
    state.runAgent.mockImplementation(async (o) => {
      o.onText('Half')
      throw new Error('network down')
    })
    const chatId = repo.createChat(db, lessonId, 'First')
    repo.appendMessage(db, chatId, { role: 'user', content: 'First' })
    repo.appendMessage(db, chatId, { role: 'assistant', content: 'Reply' })
    repo.setChatClaudeSession(db, chatId, 'sess', 2)

    const events = await send(lessonId, chatId, 'Second')
    expect(events.at(-1)).toMatchObject({ type: 'error', message: 'network down' })
    expect(state.runAgent).toHaveBeenCalledTimes(1)
  })
})

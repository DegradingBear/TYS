import { describe, expect, it } from 'vitest'
import { applyChatEvent, needsRetry, startReply, type ChatMessage } from './chatMessages'

const msg = (p: Partial<ChatMessage>): ChatMessage => ({
  id: 'm',
  role: 'assistant',
  content: '',
  status: 'done',
  ...p
})
const ids = (() => {
  let n = 0
  return () => `id${n++}`
})()

describe('chat message updates', () => {
  it('starts a reply, dropping earlier failed replies', () => {
    const before = [msg({ role: 'user', content: 'q' }), msg({ status: 'error', error: 'x' })]
    const after = startReply(before, 'again', 'r1', ids)
    expect(after.map((m) => [m.role, m.status, m.content])).toEqual([
      ['user', 'done', 'q'],
      ['user', 'done', 'again'],
      ['assistant', 'streaming', '']
    ])
    expect(startReply(before, null, 'r2', ids)).toHaveLength(2) // retry: no new user message
  })

  it('streams, resets and finishes the live reply', () => {
    let ms = startReply([], 'q', 'r', ids)
    ms = applyChatEvent(ms, { requestId: 'r', type: 'delta', text: 'Hello wor' })
    ms = applyChatEvent(ms, { requestId: 'r', type: 'reset', length: 3 })
    ms = applyChatEvent(ms, { requestId: 'r', type: 'delta', text: 'world' })
    ms = applyChatEvent(ms, { requestId: 'r', type: 'done' })
    expect(ms.at(-1)).toMatchObject({ content: 'Hello world', status: 'done' })
    // Events after the reply finished are ignored.
    expect(applyChatEvent(ms, { requestId: 'r', type: 'delta', text: '!' })).toBe(ms)
  })

  it('marks errors and offers a retry', () => {
    const ms = applyChatEvent(startReply([], 'q', 'r', ids), {
      requestId: 'r',
      type: 'error',
      message: 'boom'
    })
    expect(ms.at(-1)).toMatchObject({ status: 'error', error: 'boom' })
    expect(needsRetry(ms)).toBe(true)
    expect(needsRetry([msg({ role: 'user' })])).toBe(true)
    expect(needsRetry([msg({})])).toBe(false)
  })
})

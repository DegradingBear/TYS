import type { ChatEvent } from '../../../shared/chat'
import type { StoredMessage } from '../../../shared/data'

/** A message as shown in the chat panel: stored messages plus the live reply. */
export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  status: 'streaming' | 'done' | 'error'
  error?: string
}

export function fromStored(m: StoredMessage): ChatMessage {
  return { id: m.id, role: m.role, content: m.content, status: 'done' }
}

/**
 * The list after starting a request: earlier failed replies are dropped (they were never
 * saved), the learner's new message is added (none on a retry), and an empty streaming
 * reply with id `replyId` is appended.
 */
export function startReply(
  messages: ChatMessage[],
  text: string | null,
  replyId: string,
  newId: () => string = () => crypto.randomUUID()
): ChatMessage[] {
  const next = messages.filter((m) => m.status !== 'error')
  if (text !== null) next.push({ id: newId(), role: 'user', content: text, status: 'done' })
  next.push({ id: replyId, role: 'assistant', content: '', status: 'streaming' })
  return next
}

/** Applies a streamed chat event to the live reply (the last message). */
export function applyChatEvent(messages: ChatMessage[], ev: ChatEvent): ChatMessage[] {
  const last = messages[messages.length - 1]
  if (!last || last.role !== 'assistant' || last.status !== 'streaming') return messages
  const replace = (m: ChatMessage): ChatMessage[] => [...messages.slice(0, -1), m]
  switch (ev.type) {
    case 'delta':
      return replace({ ...last, content: last.content + ev.text })
    case 'reset':
      return replace({
        ...last,
        content: last.content.slice(0, Math.max(0, last.content.length - ev.length))
      })
    case 'done':
      return replace({ ...last, status: 'done' })
    case 'error':
      return replace({ ...last, status: 'error', error: ev.message })
  }
}

/** The conversation ends with the learner's message, or a failed reply: offer Retry. */
export function needsRetry(messages: ChatMessage[]): boolean {
  const last = messages[messages.length - 1]
  return last?.role === 'user' || last?.status === 'error'
}

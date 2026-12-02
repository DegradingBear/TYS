import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatTurn, LessonContext, ProviderId } from '../../../shared/chat'

export interface ChatMessage extends ChatTurn {
  id: string
  status: 'streaming' | 'done' | 'error'
  error?: string
}

interface ClaudeSession {
  id: string
  /** Number of conversation turns this session has seen. */
  turns: number
}

/**
 * Conversation state for the lesson chat panel. Kept in memory for now; it will move
 * to the database when persistence is added.
 */
export interface LessonChat {
  messages: ChatMessage[]
  busy: boolean
  send: (text: string) => void
  retry: () => void
  stop: () => void
  reset: () => void
}

export function useLessonChat(lesson: LessonContext, provider: ProviderId): LessonChat {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [activeRequest, setActiveRequest] = useState<string | null>(null)
  const claudeSession = useRef<ClaudeSession | null>(null)
  // Deltas arrive per token; buffer them and render at most once per frame.
  const pending = useRef('')
  const frame = useRef<number | null>(null)
  const activeRef = useRef<string | null>(null)

  const flush = useCallback(() => {
    frame.current = null
    const text = pending.current
    if (!text) return
    pending.current = ''
    setMessages((ms) => {
      const last = ms[ms.length - 1]
      if (!last || last.role !== 'assistant') return ms
      return [...ms.slice(0, -1), { ...last, content: last.content + text }]
    })
  }, [])

  useEffect(() => {
    return window.api.chat.onEvent((ev) => {
      if (ev.requestId !== activeRef.current) return
      if (ev.type === 'delta') {
        pending.current += ev.text
        if (frame.current === null) frame.current = requestAnimationFrame(flush)
        return
      }
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      flush()
      activeRef.current = null
      setActiveRequest(null)
      setMessages((ms) => {
        const last = ms[ms.length - 1]
        if (!last || last.role !== 'assistant') return ms
        const updated: ChatMessage =
          ev.type === 'error'
            ? { ...last, status: 'error', error: ev.message }
            : { ...last, status: 'done' }
        if (ev.type === 'done' && ev.claudeSessionId) {
          // The session now holds every turn up to and including this reply.
          claudeSession.current = { id: ev.claudeSessionId, turns: ms.length }
        }
        return [...ms.slice(0, -1), updated]
      })
    })
  }, [flush])

  const start = useCallback(
    (history: ChatMessage[]) => {
      const requestId = crypto.randomUUID()
      // A reply stopped before any text arrived is empty; the API rejects empty turns.
      const turns: ChatTurn[] = history
        .filter((m) => m.content.trim())
        .map(({ role, content }) => ({ role, content }))
      // Resume the Claude Code session only if it has seen every earlier turn
      // (not the case after switching providers mid-conversation).
      const session = claudeSession.current
      const claudeSessionId =
        provider === 'claude-code' && session && session.turns === turns.length - 1
          ? session.id
          : undefined

      activeRef.current = requestId
      setActiveRequest(requestId)
      setMessages([
        ...history,
        { id: requestId, role: 'assistant', content: '', status: 'streaming' }
      ])
      window.api.chat
        .send({ requestId, provider, lesson, history: turns, claudeSessionId })
        .catch((err: unknown) => {
          activeRef.current = null
          setActiveRequest(null)
          setMessages((ms) => [
            ...ms.slice(0, -1),
            { ...ms[ms.length - 1], status: 'error', error: String(err) }
          ])
        })
    },
    [lesson, provider]
  )

  const send = useCallback(
    (text: string) => {
      const content = text.trim()
      if (!content || activeRef.current) return
      // Drop a failed reply before continuing so the history stays user/assistant pairs.
      const base = messages.filter((m) => m.status !== 'error')
      start([...base, { id: crypto.randomUUID(), role: 'user', content, status: 'done' }])
    },
    [messages, start]
  )

  const retry = useCallback(() => {
    if (activeRef.current) return
    const last = messages[messages.length - 1]
    if (last?.role === 'assistant' && last.status === 'error') start(messages.slice(0, -1))
  }, [messages, start])

  const stop = useCallback(() => {
    if (activeRef.current) void window.api.chat.cancel(activeRef.current)
  }, [])

  const reset = useCallback(() => {
    stop()
    activeRef.current = null
    setActiveRequest(null)
    claudeSession.current = null
    setMessages([])
  }, [stop])

  return { messages, busy: activeRequest !== null, send, retry, stop, reset }
}

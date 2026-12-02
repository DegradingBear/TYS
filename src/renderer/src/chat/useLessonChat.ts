import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatSummary, StoredMessage } from '../../../shared/data'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  status: 'streaming' | 'done' | 'error'
  error?: string
}

export interface LessonChat {
  chats: ChatSummary[]
  /** The open conversation, or null for a new (not yet saved) one. */
  chatId: string | null
  messages: ChatMessage[]
  busy: boolean
  /** The last message is the student's with no reply (e.g. a failed request). */
  awaitingReply: boolean
  openChat: (chatId: string | null) => void
  send: (text: string) => void
  retry: () => void
  stop: () => void
}

/**
 * Tutor conversations for one lesson. Conversations are saved in the database by the
 * main process; this hook shows them and streams new replies.
 */
export function useLessonChat(lessonId: string): LessonChat {
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [chatId, setChatId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [busy, setBusy] = useState(false)
  const activeRequest = useRef<string | null>(null)
  // Deltas arrive per token; buffer them and render at most once per frame.
  const pending = useRef('')
  const frame = useRef<number | null>(null)

  const refreshChats = useCallback(async () => {
    const list = await window.api.chats.list(lessonId)
    setChats(list)
    return list
  }, [lessonId])

  const loadMessages = useCallback(async (id: string | null) => {
    const stored = id ? await window.api.chats.messages(id) : []
    setChatId(id)
    setMessages(stored.map(toChatMessage))
  }, [])

  // Open the most recent conversation for this lesson.
  useEffect(() => {
    let live = true
    void window.api.chats.list(lessonId).then(async (list) => {
      const first = list[0]?.id ?? null
      const stored = first ? await window.api.chats.messages(first) : []
      if (!live) return
      setChats(list)
      setChatId(first)
      setMessages(stored.map(toChatMessage))
    })
    return () => {
      live = false
    }
  }, [lessonId])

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
      if (ev.requestId !== activeRequest.current) return
      if (ev.type === 'delta') {
        pending.current += ev.text
        if (frame.current === null) frame.current = requestAnimationFrame(flush)
        return
      }
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      flush()
      activeRequest.current = null
      setBusy(false)
      setMessages((ms) => {
        const last = ms[ms.length - 1]
        if (!last || last.role !== 'assistant') return ms
        // An error leaves nothing saved for the reply: drop the empty bubble, keep the error.
        const updated: ChatMessage =
          ev.type === 'error'
            ? { ...last, status: 'error', error: ev.message }
            : { ...last, status: 'done' }
        return [...ms.slice(0, -1), updated]
      })
      void refreshChats()
    })
  }, [flush, refreshChats])

  const start = useCallback(
    (text: string | null, base: ChatMessage[]) => {
      const requestId = crypto.randomUUID()
      activeRequest.current = requestId
      setBusy(true)
      const next = [...base]
      if (text !== null)
        next.push({ id: crypto.randomUUID(), role: 'user', content: text, status: 'done' })
      next.push({ id: requestId, role: 'assistant', content: '', status: 'streaming' })
      setMessages(next)
      window.api.chat
        .send({ requestId, lessonId, chatId, text })
        .then((res) => setChatId(res.chatId))
        .catch((err: unknown) => {
          activeRequest.current = null
          setBusy(false)
          setMessages((ms) => [
            ...ms.slice(0, -1),
            {
              ...ms[ms.length - 1],
              status: 'error',
              error: err instanceof Error ? err.message : String(err)
            }
          ])
        })
    },
    [lessonId, chatId]
  )

  const settled = messages.filter((m) => m.status !== 'error')

  const send = useCallback(
    (text: string) => {
      if (!text.trim() || activeRequest.current) return
      start(text.trim(), settled)
    },
    [settled, start]
  )

  const retry = useCallback(() => {
    if (activeRequest.current) return
    start(null, settled)
  }, [settled, start])

  const stop = useCallback(() => {
    if (activeRequest.current) void window.api.chat.cancel(activeRequest.current)
  }, [])

  const openChat = useCallback(
    (id: string | null) => {
      if (activeRequest.current) return
      void loadMessages(id)
    },
    [loadMessages]
  )

  const last = messages[messages.length - 1]
  const awaitingReply = !busy && !!chatId && (last?.role === 'user' || last?.status === 'error')

  return { chats, chatId, messages, busy, awaitingReply, openChat, send, retry, stop }
}

function toChatMessage(m: StoredMessage): ChatMessage {
  return { id: m.id, role: m.role, content: m.content, status: 'done' }
}

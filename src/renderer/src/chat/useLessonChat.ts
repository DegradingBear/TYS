import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatSummary } from '../../../shared/data'
import {
  applyChatEvent,
  fromStored,
  needsRetry,
  startReply,
  type ChatMessage
} from './chatMessages'

export type { ChatMessage } from './chatMessages'

export interface LessonChat {
  chats: ChatSummary[]
  /** The open conversation, or null for a new (not yet saved) one. */
  chatId: string | null
  messages: ChatMessage[]
  busy: boolean
  /** The last message is the learner's with no reply (e.g. a failed request). */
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
  // Read by `start`, so send/retry stay stable instead of changing with every message.
  const chatIdRef = useRef(chatId)
  useEffect(() => {
    chatIdRef.current = chatId
  }, [chatId])

  /** Shows conversation `id` (or a new, empty one), unless superseded meanwhile. */
  const load = useCallback(async (id: string | null, isLive: () => boolean = () => true) => {
    const stored = id ? await window.api.chats.messages(id) : []
    if (!isLive()) return
    setChatId(id)
    setMessages(stored.map(fromStored))
  }, [])

  // On opening a lesson, show its most recent conversation.
  useEffect(() => {
    let live = true
    void window.api.chats.list(lessonId).then((list) => {
      if (!live) return
      setChats(list)
      return load(list[0]?.id ?? null, () => live)
    })
    return () => {
      live = false
    }
  }, [lessonId, load])

  useEffect(() => {
    return window.api.chat.onEvent((ev) => {
      if (ev.requestId !== activeRequest.current) return
      setMessages((ms) => applyChatEvent(ms, ev))
      if (ev.type === 'done' || ev.type === 'error') {
        activeRequest.current = null
        setBusy(false)
        void window.api.chats.list(lessonId).then(setChats)
      }
    })
  }, [lessonId])

  /** Sends `text` (or, with null, retries the reply to the last message). */
  const start = useCallback(
    (text: string | null) => {
      if (activeRequest.current) return
      const requestId = crypto.randomUUID()
      activeRequest.current = requestId
      setBusy(true)
      setMessages((ms) => startReply(ms, text, requestId))
      window.api.chat
        .send({ requestId, lessonId, chatId: chatIdRef.current, text })
        .then((res) => setChatId(res.chatId))
        .catch((err: unknown) => {
          // The request never started (e.g. invalid input): show it on the reply bubble.
          activeRequest.current = null
          setBusy(false)
          const message = err instanceof Error ? err.message : String(err)
          setMessages((ms) => applyChatEvent(ms, { requestId, type: 'error', message }))
        })
    },
    [lessonId]
  )

  const send = useCallback(
    (text: string) => {
      if (text.trim()) start(text.trim())
    },
    [start]
  )
  const retry = useCallback(() => start(null), [start])
  const stop = useCallback(() => {
    if (activeRequest.current) void window.api.chat.cancel(activeRequest.current)
  }, [])
  const openChat = useCallback(
    (id: string | null) => {
      if (!activeRequest.current) void load(id)
    },
    [load]
  )

  return {
    chats,
    chatId,
    messages,
    busy,
    awaitingReply: !busy && chatId !== null && needsRetry(messages),
    openChat,
    send,
    retry,
    stop
  }
}

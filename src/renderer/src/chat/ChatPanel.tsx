import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { API_MODEL_LABEL, type ProviderId } from '../../../shared/chat'
import { timeAgo } from '../lib/format'
import { Markdown } from '../markdown/Markdown'
import { useAppSettings } from '../settings/appSettings'
import { useLessonChat, type ChatMessage } from './useLessonChat'
import { CloseIcon, NewChatIcon, SendIcon, StopIcon } from './icons'

const SUGGESTIONS = [
  'Summarize this lesson in 3 bullet points',
  'Quiz me on this lesson',
  'Explain the hardest part more simply',
  'Give me a practice problem'
]

export function ChatPanel({
  lessonId,
  onClose
}: {
  lessonId: string
  onClose: () => void
}): React.JSX.Element {
  // The provider is an app-wide setting (Settings dialog), not chosen per chat.
  const { settings, openSettings } = useAppSettings()
  const provider: ProviderId = settings?.provider ?? 'api'
  const chat = useLessonChat(lessonId)
  const { chats, chatId, messages, busy, awaitingReply, openChat, send, retry, stop } = chat
  const [draft, setDraft] = useState('')

  const submit = (text = draft): void => {
    if (!text.trim() || busy) return
    send(text)
    setDraft('')
  }

  const notReady =
    settings && provider === 'claude-code' && !settings.claudePath
      ? 'Claude Code was not found on this computer. Install it, or switch to the API in Settings.'
      : null

  return (
    <aside className="chat" aria-label="Tutor chat">
      <header className="chat__header">
        <div className="chat__title">Tutor</div>
        {chats.length ? (
          <select
            className="chat__history"
            value={chatId ?? ''}
            onChange={(e) => openChat(e.target.value || null)}
            disabled={busy}
            aria-label="Conversation"
          >
            <option value="">New conversation</option>
            {chats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title || 'Untitled'} · {timeAgo(c.updatedAt)}
              </option>
            ))}
          </select>
        ) : null}
        <div className="chat__header-actions">
          <IconButton
            label="New conversation"
            onClick={() => openChat(null)}
            disabled={busy || chatId === null}
          >
            <NewChatIcon />
          </IconButton>
          <IconButton label="Close tutor" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
      </header>

      <MessageList
        messages={messages}
        awaitingReply={awaitingReply}
        onRetry={retry}
        onSuggestion={submit}
      />

      {notReady ? <div className="chat__notice">{notReady}</div> : null}

      <form
        className="chat__composer"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <AutoGrowTextarea value={draft} onChange={setDraft} onEnter={() => submit()} />
        {busy ? (
          <button
            type="button"
            className="chat__send chat__send--stop"
            onClick={stop}
            aria-label="Stop"
          >
            <StopIcon />
          </button>
        ) : (
          <button type="submit" className="chat__send" disabled={!draft.trim()} aria-label="Send">
            <SendIcon />
          </button>
        )}
      </form>
      <button
        type="button"
        className="chat__footer"
        onClick={openSettings}
        title="Change the AI provider in Settings"
      >
        {provider === 'api' ? `${API_MODEL_LABEL} · Claude API` : 'Claude Code · your local login'}
      </button>
    </aside>
  )
}

function MessageList({
  messages,
  awaitingReply,
  onRetry,
  onSuggestion
}: {
  messages: ChatMessage[]
  awaitingReply: boolean
  onRetry: () => void
  onSuggestion: (text: string) => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)

  // Follow the stream while the user is at the bottom; stop following if they scroll up.
  useLayoutEffect(() => {
    const el = ref.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [messages])

  if (!messages.length) {
    return (
      <div className="chat__messages chat__empty">
        <p>Ask anything about this lesson.</p>
        <div className="chat__suggestions">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => onSuggestion(s)}>
              {s}
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div
      className="chat__messages"
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget
        stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
    >
      {messages.map((m) =>
        m.role === 'user' ? (
          <div key={m.id} className="msg msg--user">
            {m.content}
          </div>
        ) : (
          <div key={m.id} className="msg msg--assistant">
            {m.content ? <Markdown content={m.content} /> : null}
            {m.status === 'streaming' && !m.content ? <TypingDots /> : null}
            {m.status === 'done' && !m.content ? (
              <span className="msg__muted">Stopped.</span>
            ) : null}
            {m.status === 'error' ? <div className="msg__error">{m.error}</div> : null}
          </div>
        )
      )}
      {awaitingReply ? (
        <div className="msg__retry">
          <span>
            {messages[messages.length - 1]?.status === 'error'
              ? 'The reply failed.'
              : 'No reply yet.'}
          </span>
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : null}
    </div>
  )
}

function AutoGrowTextarea({
  value,
  onChange,
  onEnter
}: {
  value: string
  onChange: (v: string) => void
  onEnter: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [value])
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      onEnter()
    }
  }
  return (
    <textarea
      ref={ref}
      className="chat__input"
      rows={1}
      value={value}
      placeholder="Ask about the lesson…"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      aria-label="Message"
    />
  )
}

function IconButton({
  label,
  onClick,
  disabled,
  children
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="icon-btn"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  )
}

function TypingDots(): React.JSX.Element {
  return (
    <span className="typing" aria-label="Thinking">
      <span />
      <span />
      <span />
    </span>
  )
}

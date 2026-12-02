import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { API_MODEL_LABEL, type LessonContext, type ProviderId } from '../../../shared/chat'
import { Markdown } from '../markdown/Markdown'
import { useSettings } from './useSettings'
import { useLessonChat, type ChatMessage } from './useLessonChat'
import { SettingsPanel } from './SettingsPanel'
import { CloseIcon, GearIcon, NewChatIcon, SendIcon, StopIcon } from './icons'

const SUGGESTIONS = [
  'Summarize this lesson in 3 bullet points',
  'Quiz me on this lesson',
  'Explain the hardest part more simply',
  'Give me a practice problem'
]

export function ChatPanel({
  lesson,
  onClose
}: {
  lesson: LessonContext
  onClose: () => void
}): React.JSX.Element {
  const { settings, update, error: settingsError } = useSettings()
  const provider: ProviderId = settings?.provider ?? 'api'
  const { messages, busy, send, retry, stop, reset } = useLessonChat(lesson, provider)
  const [draft, setDraft] = useState('')
  const [showSettings, setShowSettings] = useState(false)

  const submit = (text = draft): void => {
    if (!text.trim() || busy) return
    send(text)
    setDraft('')
  }

  const notReady =
    settings && provider === 'claude-code' && !settings.claudePath
      ? 'Claude Code was not found on this computer. Install it, or switch to the API.'
      : null

  return (
    <aside className="chat" aria-label="Tutor chat">
      <header className="chat__header">
        <div className="chat__title">Tutor</div>
        <select
          className="chat__provider"
          value={provider}
          onChange={(e) => void update({ provider: e.target.value as ProviderId })}
          aria-label="AI provider"
          disabled={!settings}
        >
          <option value="api">Claude API</option>
          <option value="claude-code">Claude Code (local)</option>
        </select>
        <div className="chat__header-actions">
          <IconButton label="New conversation" onClick={reset} disabled={!messages.length}>
            <NewChatIcon />
          </IconButton>
          <IconButton
            label="Settings"
            onClick={() => setShowSettings((s) => !s)}
            pressed={showSettings}
          >
            <GearIcon />
          </IconButton>
          <IconButton label="Close tutor" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
      </header>

      {showSettings && settings ? (
        <SettingsPanel settings={settings} update={update} onDone={() => setShowSettings(false)} />
      ) : null}
      {settingsError ? (
        <div className="chat__notice chat__notice--error">{settingsError}</div>
      ) : null}

      <MessageList messages={messages} onRetry={retry} onSuggestion={submit} />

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
      <div className="chat__footer">
        {provider === 'api' ? `${API_MODEL_LABEL} · Claude API` : 'Claude Code · your local login'}
      </div>
    </aside>
  )
}

function MessageList({
  messages,
  onRetry,
  onSuggestion
}: {
  messages: ChatMessage[]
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
      {messages.map((m, i) =>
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
            {m.status === 'error' ? (
              <div className="msg__error">
                {m.error}
                {i === messages.length - 1 ? (
                  <button type="button" onClick={onRetry}>
                    Retry
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        )
      )}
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
  pressed,
  children
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="icon-btn"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed}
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

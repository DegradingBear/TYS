import { useLayoutEffect, useRef } from 'react'
import { Markdown } from '../markdown/Markdown'
import type { ChatMessage } from './chatMessages'

const SUGGESTIONS = [
  'Summarize this lesson in 3 bullet points',
  'Quiz me on this lesson',
  'Explain the hardest part more simply',
  'Give me a practice problem'
]

/** Distance from the bottom (px) within which the list keeps following new text. */
const STICK_THRESHOLD = 40

/** The conversation, or suggested first questions when it's empty. */
export function MessageList({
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

  // Follow the stream while the learner is at the bottom; stop if they scroll up.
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

  const lastFailed = messages[messages.length - 1]?.status === 'error'
  return (
    <div
      className="chat__messages"
      ref={ref}
      aria-live="polite"
      onScroll={(e) => {
        const el = e.currentTarget
        stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD
      }}
    >
      {messages.map((m) =>
        m.role === 'user' ? (
          <div key={m.id} className="msg msg--user">
            {m.content}
          </div>
        ) : (
          <AssistantMessage key={m.id} message={m} />
        )
      )}
      {awaitingReply ? (
        <div className="msg__retry">
          <span>{lastFailed ? 'The reply failed.' : 'No reply yet.'}</span>
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : null}
    </div>
  )
}

function AssistantMessage({ message: m }: { message: ChatMessage }): React.JSX.Element {
  return (
    <div className="msg msg--assistant">
      {m.content ? <Markdown content={m.content} streaming={m.status === 'streaming'} /> : null}
      {m.status === 'streaming' && !m.content ? <TypingDots /> : null}
      {m.status === 'done' && !m.content ? <span className="msg__muted">Stopped.</span> : null}
      {m.status === 'error' ? (
        <div className="msg__error" role="alert">
          {m.error}
        </div>
      ) : null}
    </div>
  )
}

function TypingDots(): React.JSX.Element {
  return (
    <span className="typing" role="status" aria-label="Thinking">
      <span />
      <span />
      <span />
    </span>
  )
}

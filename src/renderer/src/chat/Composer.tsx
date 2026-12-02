import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { SendIcon, StopIcon } from './icons'

const MAX_INPUT_HEIGHT = 180

/**
 * Message box with a send button, or a stop button while a reply is streaming.
 * Enter sends, Shift+Enter adds a line.
 */
export function Composer({
  busy,
  onSend,
  onStop,
  placeholder = 'Ask about the lesson…',
  className
}: {
  busy: boolean
  onSend: (text: string) => void
  onStop: () => void
  placeholder?: string
  className?: string
}): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const submit = (): void => {
    if (!draft.trim() || busy) return
    onSend(draft)
    setDraft('')
  }
  return (
    <form
      className={className ? `chat__composer ${className}` : 'chat__composer'}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <AutoGrowTextarea
        value={draft}
        onChange={setDraft}
        onEnter={submit}
        placeholder={placeholder}
      />
      {busy ? (
        <button
          type="button"
          className="chat__send chat__send--stop"
          onClick={onStop}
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
  )
}

function AutoGrowTextarea({
  value,
  onChange,
  onEnter,
  placeholder
}: {
  value: string
  onChange: (v: string) => void
  onEnter: () => void
  placeholder: string
}): React.JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_INPUT_HEIGHT)}px`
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
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      aria-label="Message"
    />
  )
}

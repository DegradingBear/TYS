import { useState } from 'react'

/**
 * Edits one text value in place. Enter saves (⌘/Ctrl+Enter when multiline), Escape
 * cancels. Saving is async: the field stays open with the error shown if it fails, and
 * `onDone` runs only after a successful save or a cancel.
 */
export function InlineEdit({
  value,
  label,
  onSave,
  onDone,
  multiline,
  required = true,
  maxLength,
  className
}: {
  value: string
  /** Accessible name of the field, e.g. "Goal title". */
  label: string
  onSave: (value: string) => Promise<void>
  onDone: () => void
  multiline?: boolean
  required?: boolean
  maxLength?: number
  className?: string
}): React.JSX.Element {
  const [draft, setDraft] = useState(value)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const invalid = required && !draft.trim()

  const save = (): void => {
    if (invalid || pending) return
    if (draft.trim() === value.trim()) return onDone()
    setPending(true)
    setError(null)
    onSave(draft.trim()).then(onDone, (e: unknown) => {
      setError(e instanceof Error ? e.message : String(e))
      setPending(false)
    })
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onDone()
    } else if (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      save()
    }
  }

  const common = {
    value: draft,
    autoFocus: true,
    disabled: pending,
    maxLength,
    'aria-label': label,
    'aria-invalid': invalid || undefined,
    onKeyDown,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setDraft(e.target.value)
  }

  return (
    <div className={className ? `inline-edit ${className}` : 'inline-edit'}>
      {multiline ? <textarea rows={4} {...common} /> : <input {...common} />}
      <div className="inline-edit__actions">
        {error ? <span className="form__error">{error}</span> : null}
        <button type="button" className="btn btn--small" onClick={onDone} disabled={pending}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn--small btn--primary"
          onClick={save}
          disabled={invalid || pending}
        >
          {pending ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  )
}

// TEMPORARY (dev notes): a top-bar button for jotting down things to fix while testing the
// app. Notes are appended to dev-feedback.md in the project root (src/main/devFeedback.ts).
// Remove this folder, its use in TopBar.tsx and the main/preload parts when done.
import { useState } from 'react'
import { NoteIcon } from '../chat/icons'
import { IconButton } from '../components/IconButton'
import { Modal } from '../components/Modal'

/** `where` labels the note with the page it was written on (the breadcrumb trail). */
export function DevFeedbackButton({ where }: { where: string }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <>
      <IconButton label="Dev feedback note" onClick={() => setOpen(true)}>
        <NoteIcon />
      </IconButton>
      {open ? <DevFeedbackDialog where={where} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function DevFeedbackDialog({
  where,
  onClose
}: {
  where: string
  onClose: () => void
}): React.JSX.Element {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = (): void => {
    if (!text.trim() || busy) return
    setBusy(true)
    setError(null)
    window.api.devFeedback.add(text, where).then(onClose, (err: unknown) => {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    })
  }

  return (
    <Modal title="Feedback (dev notes)" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <label className="form__field">
          <span>
            What should be fixed? <em>Page: {where}</em>
          </span>
          <textarea
            autoFocus
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                save()
              }
            }}
          />
        </label>
        {error ? <p className="form__error">{error}</p> : null}
        <div className="form__actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={!text.trim() || busy}>
            Save note (⌘↵)
          </button>
        </div>
      </form>
    </Modal>
  )
}

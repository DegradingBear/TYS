import { useState } from 'react'
import { Modal } from '../components/Modal'

export interface GoalFormValues {
  title: string
  description: string
  notes: string
}

/** Create or edit a goal. `notes` (example questions, etc.) is only asked for on create. */
export function GoalDialog({
  initial,
  onSubmit,
  onClose
}: {
  initial?: { title: string; description: string }
  onSubmit: (values: GoalFormValues) => Promise<void>
  onClose: () => void
}): React.JSX.Element {
  const editing = !!initial
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <Modal title={editing ? 'Edit goal' : 'New goal'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim() || busy) return
          setBusy(true)
          onSubmit({ title, description, notes }).catch((err: unknown) => {
            setError(err instanceof Error ? err.message : String(err))
            setBusy(false)
          })
        }}
      >
        <label className="form__field">
          <span>Goal</span>
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Understand how neural networks learn"
            maxLength={300}
          />
        </label>
        <label className="form__field">
          <span>What do you want to be able to do?</span>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the understanding you're after, or the kind of exam questions you want to be able to answer."
          />
        </label>
        {!editing ? (
          <label className="form__field">
            <span>
              Example questions or notes <em>(optional)</em>
            </span>
            <textarea
              rows={5}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Paste past exam questions, a syllabus, or notes. You can attach files on the goal page."
            />
          </label>
        ) : null}
        {error ? <p className="form__error">{error}</p> : null}
        <div className="form__actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={!title.trim() || busy}>
            {editing ? 'Save' : 'Create goal'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

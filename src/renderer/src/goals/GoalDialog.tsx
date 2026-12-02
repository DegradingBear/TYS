import { useState } from 'react'
import { Modal } from '../components/Modal'

export interface GoalFormValues {
  title: string
  description: string
}

/** Edit a goal's title and description. (New goals start from the New goal page.) */
export function GoalDialog({
  initial,
  onSubmit,
  onClose
}: {
  initial: GoalFormValues
  onSubmit: (values: GoalFormValues) => Promise<void>
  onClose: () => void
}): React.JSX.Element {
  const [title, setTitle] = useState(initial.title)
  const [description, setDescription] = useState(initial.description)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <Modal title="Edit goal" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim() || busy) return
          setBusy(true)
          onSubmit({ title, description }).catch((err: unknown) => {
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
            maxLength={300}
          />
        </label>
        <label className="form__field">
          <span>What do you want to be able to do?</span>
          <textarea rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {error ? <p className="form__error">{error}</p> : null}
        <div className="form__actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={!title.trim() || busy}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  )
}

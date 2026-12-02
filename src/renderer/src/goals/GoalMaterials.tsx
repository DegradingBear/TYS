import { useState } from 'react'
import type { AttachedFile, GoalDetail, MaterialView, SkippedFile } from '../../../shared/data'
import { ConfirmButton } from '../components/ConfirmDialog'
import { fileSize, plural } from '../lib/format'

const DESCRIPTION_SUGGESTIONS = [
  'Past paper',
  'Mark scheme',
  'Notes',
  'Syllabus',
  'Textbook chapter'
]

/**
 * Runs an action that changes materials, shows its error if it fails, and refreshes the
 * goal if it succeeds. Resolves to whether it succeeded, so callers only move on (close a
 * form, clear a list) when it did.
 */
function useMaterialAction(onChanged: () => void): {
  error: string | null
  run: (fn: () => Promise<unknown>) => Promise<boolean>
} {
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    try {
      await fn()
      setError(null)
      onChanged()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    }
  }
  return { error, run }
}

/** A goal's materials: attached files and pasted text, with descriptions. */
export function GoalMaterials({
  goal,
  onChanged
}: {
  goal: GoalDetail
  onChanged: () => void
}): React.JSX.Element {
  const { error, run } = useMaterialAction(onChanged)
  const [adding, setAdding] = useState(false)
  const [attaching, setAttaching] = useState(false)
  // Files waiting for a description; a second attach adds to the list instead of replacing it.
  const [toDescribe, setToDescribe] = useState<AttachedFile[]>([])
  const [skipped, setSkipped] = useState<SkippedFile[]>([])

  const attach = async (): Promise<void> => {
    if (attaching) return
    setAttaching(true)
    await run(async () => {
      const result = await window.api.materials.addFiles(goal.id)
      setToDescribe((files) => [...files, ...result.attached])
      setSkipped(result.skipped)
    })
    setAttaching(false)
  }

  return (
    <section className="materials">
      <div className="materials__head">
        <h1>Materials</h1>
        <div className="materials__actions">
          <button type="button" className="btn" onClick={() => setAdding((a) => !a)}>
            Add text
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={attaching}
            onClick={() => void attach()}
          >
            {attaching ? 'Reading files…' : 'Attach files'}
          </button>
        </div>
      </div>
      <p className="muted materials__hint">
        Past papers, notes or a syllabus. The planner and lesson writer look things up in them.
      </p>

      {skipped.length ? (
        <div className="form__error" role="status">
          Not attached:{' '}
          {skipped.map((s, i) => (
            <span key={`${s.name}-${i}`}>
              {i ? '; ' : ''}
              {s.name} ({s.reason})
            </span>
          ))}
          .{' '}
          <button type="button" className="link" onClick={() => setSkipped([])}>
            Dismiss
          </button>
        </div>
      ) : null}

      {toDescribe.length ? (
        <DescribeAttached
          files={toDescribe}
          onDone={async (descriptions) => {
            const ok = await run(async () => {
              for (const f of toDescribe) {
                const d = descriptions[f.id]?.trim()
                if (d) await window.api.materials.update(f.id, { description: d })
              }
            })
            if (ok) setToDescribe([])
          }}
        />
      ) : null}

      {adding ? (
        <AddTextForm
          onCancel={() => setAdding(false)}
          onAdd={async ({ name, description, text }) => {
            const ok = await run(() =>
              window.api.materials.addText(goal.id, name.trim() || 'Notes', text, description)
            )
            if (ok) setAdding(false)
            return ok
          }}
        />
      ) : null}
      {error ? <p className="form__error">{error}</p> : null}

      {goal.materials.length ? (
        <ul className="material-list">
          {goal.materials.map((m) => (
            <MaterialRow
              key={m.id}
              m={m}
              onSave={(update) => run(() => window.api.materials.update(m.id, update))}
              onRemove={async () => {
                // Errors are shown in the confirmation dialog, which stays open.
                await window.api.materials.remove(m.id)
                onChanged()
              }}
            />
          ))}
        </ul>
      ) : !adding ? (
        <p className="muted empty--small">Nothing attached yet.</p>
      ) : null}
    </section>
  )
}

function AddTextForm({
  onAdd,
  onCancel
}: {
  onAdd: (v: { name: string; description: string; text: string }) => Promise<boolean>
  onCancel: () => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  return (
    <form
      className="form form--inline"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!text.trim() || saving) return
        setSaving(true)
        await onAdd({ name, description, text })
        setSaving(false)
      }}
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Name (e.g. 2023 paper, question 4)"
        maxLength={200}
      />
      <input
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Description (e.g. Past paper question)"
        maxLength={500}
      />
      <textarea
        rows={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste text…"
        autoFocus
      />
      <div className="form__actions">
        <button type="button" className="btn btn--small" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn btn--small btn--primary"
          disabled={!text.trim() || saving}
        >
          Add
        </button>
      </div>
    </form>
  )
}

/** Shown right after attaching files: one description field per new file. */
function DescribeAttached({
  files,
  onDone
}: {
  files: AttachedFile[]
  onDone: (descriptions: Record<string, string>) => Promise<void>
}): React.JSX.Element {
  const [values, setValues] = useState<Record<string, string>>({})
  const set = (id: string, v: string): void => setValues((vs) => ({ ...vs, [id]: v }))
  return (
    <form
      className="form form--inline describe"
      onSubmit={(e) => {
        e.preventDefault()
        void onDone(values)
      }}
    >
      <p className="describe__title">
        Describe {files.length === 1 ? 'the file' : `the ${files.length} files`} you attached
      </p>
      {files.map((f, i) => (
        <div key={f.id} className="describe__file">
          <span className="describe__name">
            {f.name}
            <span className="muted">
              {f.pageCount ? ` · ${plural(f.pageCount, 'page')}` : ''}
              {f.hasText ? '' : ' · no readable text'}
            </span>
          </span>
          <input
            autoFocus={i === 0}
            value={values[f.id] ?? ''}
            onChange={(e) => set(f.id, e.target.value)}
            placeholder="e.g. Past paper 2023, Mark scheme 2023"
            maxLength={500}
            aria-label={`Description for ${f.name}`}
          />
          <div className="describe__chips">
            {DESCRIPTION_SUGGESTIONS.map((d) => (
              <button
                key={d}
                type="button"
                className="chip chip--button"
                onClick={() => set(f.id, d)}
              >
                {d}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="form__actions">
        <button type="button" className="btn btn--small" onClick={() => void onDone({})}>
          Skip
        </button>
        <button type="submit" className="btn btn--small btn--primary">
          Save descriptions
        </button>
      </div>
    </form>
  )
}

function materialDetail(m: MaterialView): string | null {
  if (m.kind === 'text') return m.preview
  return [
    m.pageCount ? plural(m.pageCount, 'page') : null,
    m.sizeBytes !== null ? fileSize(m.sizeBytes) : null,
    m.hasText ? null : 'no readable text'
  ]
    .filter(Boolean)
    .join(' · ')
}

function MaterialRow({
  m,
  onSave,
  onRemove
}: {
  m: MaterialView
  onSave: (update: { name: string; description: string }) => Promise<boolean>
  onRemove: () => Promise<void>
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState(m.name)
  const [description, setDescription] = useState(m.description)

  const startEditing = (): void => {
    setName(m.name)
    setDescription(m.description)
    setEditing(true)
  }

  if (editing) {
    return (
      <li className="material material--editing">
        <form
          className="material__edit"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!name.trim() || saving) return
            setSaving(true)
            // Stay in the editor if saving failed, so nothing typed is lost.
            if (await onSave({ name, description })) setEditing(false)
            setSaving(false)
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Name"
            maxLength={200}
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (e.g. Past paper 2023)"
            aria-label="Description"
            maxLength={500}
            autoFocus
          />
          <div className="material__edit-actions">
            <button type="button" className="btn btn--small" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--small btn--primary"
              disabled={!name.trim() || saving}
            >
              Save
            </button>
          </div>
        </form>
      </li>
    )
  }

  return (
    <li className="material">
      <span className="material__icon" aria-hidden>
        {m.kind === 'text' ? '¶' : m.mimeType?.startsWith('image/') ? '◩' : '▤'}
      </span>
      <span className="material__text">
        <span className="material__name">{m.name}</span>
        <span className="material__detail">
          {[m.description, materialDetail(m)].filter(Boolean).join(' · ')}
        </span>
      </span>
      {/* Undescribed materials keep a visible prompt; the rest show actions on hover. */}
      <button
        type="button"
        className={m.description ? 'btn btn--small btn--ghost' : 'btn btn--small'}
        onClick={startEditing}
      >
        {m.description ? 'Edit' : 'Describe'}
      </button>
      <ConfirmButton
        className="btn btn--small btn--ghost"
        title="Remove this material?"
        confirmLabel="Remove"
        danger
        message={
          <p>
            <strong>{m.name}</strong> is removed from this goal and its stored copy is deleted.
            Lessons already written from it are kept.
          </p>
        }
        onConfirm={onRemove}
      >
        Remove
      </ConfirmButton>
    </li>
  )
}

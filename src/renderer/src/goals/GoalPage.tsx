import { useState } from 'react'
import type { GoalDetail, GoalStatus, LessonSummary, MaterialView } from '../../../shared/data'
import { TopBar } from '../components/TopBar'
import { duration, fileSize, plural } from '../lib/format'
import { useLoad } from '../lib/useLoad'
import { useNav } from '../nav'
import { GoalDialog } from './GoalDialog'

const STATUS_LABEL: Record<GoalStatus, string> = {
  active: 'Active',
  completed: 'Completed',
  archived: 'Archived'
}

/** A goal: its description, ordered lessons and attached materials. */
export function GoalPage({ goalId }: { goalId: string }): React.JSX.Element {
  const { navigate } = useNav()
  const goal = useLoad(() => window.api.goals.get(goalId), [goalId])
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const g = goal.data

  const setStatus = async (status: GoalStatus): Promise<void> => {
    await window.api.goals.update(goalId, { status })
    goal.reload()
  }

  return (
    <div className="page">
      <TopBar crumbs={[{ label: 'Goals', to: { page: 'home' } }, { label: g?.title ?? '…' }]} />
      <main className="page__body">
        <div className="container container--narrow">
          {goal.error ? <p className="form__error">{goal.error}</p> : null}
          {!goal.loading && goal.data === null ? (
            <p className="muted">This goal no longer exists.</p>
          ) : null}
          {g ? (
            <>
              <section className="goal-head">
                <div className="goal-head__top">
                  <h1>{g.title}</h1>
                  {g.status !== 'active' ? (
                    <span className={`chip chip--${g.status}`}>{STATUS_LABEL[g.status]}</span>
                  ) : null}
                </div>
                {g.description ? <p className="goal-head__desc">{g.description}</p> : null}
                <GoalStats goal={g} />
                <div className="goal-head__actions">
                  <button type="button" className="btn btn--small" onClick={() => setEditing(true)}>
                    Edit
                  </button>
                  {g.status === 'active' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn--small"
                        onClick={() => void setStatus('completed')}
                      >
                        Mark completed
                      </button>
                      <button
                        type="button"
                        className="btn btn--small"
                        onClick={() => void setStatus('archived')}
                      >
                        Archive
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--small"
                      onClick={() => void setStatus('active')}
                    >
                      Make active again
                    </button>
                  )}
                  <button
                    type="button"
                    className={`btn btn--small${confirmDelete ? ' btn--danger' : ''}`}
                    onClick={async () => {
                      if (!confirmDelete) return setConfirmDelete(true)
                      await window.api.goals.delete(goalId)
                      navigate({ page: 'home' })
                    }}
                    onBlur={() => setConfirmDelete(false)}
                  >
                    {confirmDelete ? 'Click again to delete everything' : 'Delete'}
                  </button>
                </div>
              </section>

              <LessonList goal={g} onChanged={goal.reload} />
              <Materials goal={g} onChanged={goal.reload} />
            </>
          ) : null}
        </div>
      </main>

      {editing && g ? (
        <GoalDialog
          initial={{ title: g.title, description: g.description }}
          onClose={() => setEditing(false)}
          onSubmit={async (v) => {
            await window.api.goals.update(goalId, { title: v.title, description: v.description })
            setEditing(false)
            goal.reload()
          }}
        />
      ) : null}
    </div>
  )
}

function GoalStats({ goal }: { goal: GoalDetail }): React.JSX.Element | null {
  if (!goal.lessons.length) return null
  const time = goal.lessons.reduce((s, l) => s + l.timeSpentSeconds, 0)
  const pct = Math.round((goal.completedLessonCount / goal.lessonCount) * 100)
  return (
    <div className="goal-stats">
      <div className="progress progress--wide" aria-hidden>
        <div className="progress__bar" style={{ width: `${pct}%` }} />
      </div>
      <span>
        {goal.completedLessonCount} of {plural(goal.lessonCount, 'lesson')} completed
        {time ? ` · ${duration(time)} studied` : ''}
      </span>
    </div>
  )
}

function LessonList({
  goal,
  onChanged
}: {
  goal: GoalDetail
  onChanged: () => void
}): React.JSX.Element {
  const { navigate } = useNav()
  const move = async (l: LessonSummary, by: number): Promise<void> => {
    await window.api.lessons.move(l.id, l.position + by)
    onChanged()
  }
  return (
    <section className="section">
      <h2 className="section__title">Lessons</h2>
      {goal.lessons.length ? (
        <ol className="lesson-list">
          {goal.lessons.map((l, i) => (
            <li key={l.id} className={`lesson-row lesson-row--${l.progress}`}>
              <button
                type="button"
                className="lesson-row__main"
                disabled={l.status !== 'ready'}
                onClick={() => navigate({ page: 'lesson', lessonId: l.id })}
              >
                <span className="lesson-row__num" aria-hidden>
                  {l.progress === 'completed' ? '✓' : i + 1}
                </span>
                <span className="lesson-row__text">
                  <span className="lesson-row__title">{l.title}</span>
                  {l.objective ? (
                    <span className="lesson-row__objective">{l.objective}</span>
                  ) : null}
                </span>
                <span className="lesson-row__meta">{lessonMeta(l)}</span>
              </button>
              <span className="lesson-row__reorder">
                <button
                  type="button"
                  className="icon-btn icon-btn--small"
                  disabled={i === 0}
                  onClick={() => void move(l, -1)}
                  aria-label={`Move "${l.title}" up`}
                  title="Move up"
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--small"
                  disabled={i === goal.lessons.length - 1}
                  onClick={() => void move(l, 1)}
                  aria-label={`Move "${l.title}" down`}
                  title="Move down"
                >
                  ↓
                </button>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted empty--small">
          No lessons yet. Planning lessons from this goal is the next feature to be built.
        </p>
      )}
    </section>
  )
}

function lessonMeta(l: LessonSummary): string {
  if (l.status === 'planned') return 'Not written yet'
  if (l.progress === 'completed')
    return l.timeSpentSeconds ? `Done · ${duration(l.timeSpentSeconds)}` : 'Done'
  if (l.progress === 'in_progress')
    return l.timeSpentSeconds ? `In progress · ${duration(l.timeSpentSeconds)}` : 'In progress'
  return 'Not started'
}

function Materials({
  goal,
  onChanged
}: {
  goal: GoalDetail
  onChanged: () => void
}): React.JSX.Element {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn()
      setError(null)
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <section className="section">
      <div className="section__head">
        <h2 className="section__title">Materials</h2>
        <div className="section__actions">
          <button type="button" className="btn btn--small" onClick={() => setAdding((a) => !a)}>
            Add text
          </button>
          <button
            type="button"
            className="btn btn--small"
            onClick={() => void run(() => window.api.materials.addFiles(goal.id))}
          >
            Attach files
          </button>
        </div>
      </div>
      <p className="muted section__hint">
        Example questions, syllabi, notes or papers the tutor should use for this goal.
      </p>

      {adding ? (
        <form
          className="form form--inline"
          onSubmit={(e) => {
            e.preventDefault()
            if (!text.trim()) return
            void run(async () => {
              await window.api.materials.addText(goal.id, name.trim() || 'Notes', text)
              setName('')
              setText('')
              setAdding(false)
            })
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name (e.g. Past paper 2023 Q4)"
          />
          <textarea
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste text…"
            autoFocus
          />
          <div className="form__actions">
            <button type="button" className="btn btn--small" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn--small btn--primary" disabled={!text.trim()}>
              Add
            </button>
          </div>
        </form>
      ) : null}
      {error ? <p className="form__error">{error}</p> : null}

      {goal.materials.length ? (
        <ul className="material-list">
          {goal.materials.map((m) => (
            <MaterialRow
              key={m.id}
              m={m}
              onRemove={() => void run(() => window.api.materials.remove(m.id))}
            />
          ))}
        </ul>
      ) : !adding ? (
        <p className="muted empty--small">Nothing attached yet.</p>
      ) : null}
    </section>
  )
}

function MaterialRow({
  m,
  onRemove
}: {
  m: MaterialView
  onRemove: () => void
}): React.JSX.Element {
  const [confirm, setConfirm] = useState(false)
  return (
    <li className="material">
      <span className="material__icon" aria-hidden>
        {m.kind === 'text' ? '¶' : m.mimeType?.startsWith('image/') ? '◩' : '▤'}
      </span>
      <span className="material__text">
        <span className="material__name">{m.name}</span>
        <span className="material__detail">
          {m.kind === 'file'
            ? [
                m.sizeBytes !== null ? fileSize(m.sizeBytes) : null,
                m.preview === null ? 'text not extracted yet' : null
              ]
                .filter(Boolean)
                .join(' · ')
            : m.preview}
        </span>
      </span>
      <button
        type="button"
        className={`btn btn--small${confirm ? ' btn--danger' : ''}`}
        onClick={() => (confirm ? onRemove() : setConfirm(true))}
        onBlur={() => setConfirm(false)}
      >
        {confirm ? 'Remove?' : 'Remove'}
      </button>
    </li>
  )
}

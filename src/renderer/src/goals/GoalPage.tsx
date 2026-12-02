import { useState } from 'react'
import type {
  AttachedFile,
  GoalDetail,
  GoalStatus,
  LessonSummary,
  MaterialView
} from '../../../shared/data'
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
                {g.planStatus === 'planning' ? (
                  <div className="plan-banner">
                    <span>Your lesson plan isn&apos;t finished yet.</span>
                    <button
                      type="button"
                      className="btn btn--primary btn--small"
                      onClick={() => navigate({ page: 'plan', goalId })}
                    >
                      Continue planning
                    </button>
                  </div>
                ) : null}
                <div className="goal-head__actions">
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={async () => {
                      await window.api.plan.open(goalId)
                      navigate({ page: 'plan', goalId })
                    }}
                  >
                    {g.planStatus === 'none' ? 'Plan lessons' : 'Lesson plan'}
                  </button>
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
          No lessons yet. Use <strong>Plan lessons</strong> above to build a plan for this goal.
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

const DESCRIPTION_SUGGESTIONS = [
  'Past paper',
  'Mark scheme',
  'Notes',
  'Syllabus',
  'Textbook chapter'
]

function Materials({
  goal,
  onChanged
}: {
  goal: GoalDetail
  onChanged: () => void
}): React.JSX.Element {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [text, setText] = useState('')
  const [justAttached, setJustAttached] = useState<AttachedFile[]>([])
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
            onClick={() =>
              void run(async () => {
                const files = await window.api.materials.addFiles(goal.id)
                if (files.length) setJustAttached(files)
              })
            }
          >
            Attach files
          </button>
        </div>
      </div>
      <p className="muted section__hint">
        Past papers, mark schemes, syllabi or notes. Describe each one so the AI knows what it is
        and can look things up when planning and writing lessons.
      </p>

      {justAttached.length ? (
        <DescribeAttached
          files={justAttached}
          onDone={async (descriptions) => {
            await run(async () => {
              for (const f of justAttached) {
                const d = descriptions[f.id]?.trim()
                if (d) await window.api.materials.update(f.id, { description: d })
              }
              setJustAttached([])
            })
          }}
        />
      ) : null}

      {adding ? (
        <form
          className="form form--inline"
          onSubmit={(e) => {
            e.preventDefault()
            if (!text.trim()) return
            void run(async () => {
              await window.api.materials.addText(goal.id, name.trim() || 'Notes', text, description)
              setName('')
              setDescription('')
              setText('')
              setAdding(false)
            })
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
              onSave={(update) => run(() => window.api.materials.update(m.id, update))}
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

function MaterialRow({
  m,
  onSave,
  onRemove
}: {
  m: MaterialView
  onSave: (update: { name: string; description: string }) => Promise<void>
  onRemove: () => void
}): React.JSX.Element {
  const [confirm, setConfirm] = useState(false)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(m.name)
  const [description, setDescription] = useState(m.description)

  const detail =
    m.kind === 'file'
      ? [
          m.pageCount ? plural(m.pageCount, 'page') : null,
          m.sizeBytes !== null ? fileSize(m.sizeBytes) : null,
          m.hasText ? null : 'no readable text'
        ]
          .filter(Boolean)
          .join(' · ')
      : m.preview

  if (editing) {
    return (
      <li className="material material--editing">
        <form
          className="material__edit"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim()) return
            void onSave({ name, description }).then(() => setEditing(false))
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
            <button
              type="button"
              className="btn btn--small"
              onClick={() => {
                setName(m.name)
                setDescription(m.description)
                setEditing(false)
              }}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn--small btn--primary" disabled={!name.trim()}>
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
        <span className="material__name">
          {m.name}
          {m.description ? <span className="material__desc">{m.description}</span> : null}
        </span>
        <span className="material__detail">{detail}</span>
      </span>
      <button
        type="button"
        className="btn btn--small"
        onClick={() => {
          setName(m.name)
          setDescription(m.description)
          setEditing(true)
        }}
      >
        {m.description ? 'Edit' : 'Describe'}
      </button>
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

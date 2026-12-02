import { useState } from 'react'
import type { GoalStatus, GoalSummary } from '../../../shared/data'
import { TopBar } from '../components/TopBar'
import { plural, timeAgo } from '../lib/format'
import { useLoad } from '../lib/useLoad'
import { useNav } from '../nav'
import { GoalDialog } from './GoalDialog'

const TABS: { status: GoalStatus; label: string }[] = [
  { status: 'active', label: 'Active' },
  { status: 'completed', label: 'Completed' },
  { status: 'archived', label: 'Archived' }
]

/** Home: the learner's goals. */
export function HomePage(): React.JSX.Element {
  const { navigate } = useNav()
  const goals = useLoad(() => window.api.goals.list(), [])
  const [tab, setTab] = useState<GoalStatus>('active')
  const [creating, setCreating] = useState(false)

  const all = goals.data ?? []
  const shown = all.filter((g) => g.status === tab)

  const createSample = async (): Promise<void> => {
    const id = await window.api.goals.createSample()
    navigate({ page: 'goal', goalId: id })
  }

  return (
    <div className="page">
      <TopBar crumbs={[{ label: 'Goals' }]} />
      <main className="page__body">
        <div className="container">
          <div className="home__head">
            <div>
              <h1>Your goals</h1>
              <p className="muted">
                Each goal is a set of lessons working toward one understanding.
              </p>
            </div>
            <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>
              New goal
            </button>
          </div>

          {all.length ? (
            <div className="tabs" role="tablist">
              {TABS.map((t) => {
                const n = all.filter((g) => g.status === t.status).length
                return (
                  <button
                    key={t.status}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.status}
                    className="tabs__tab"
                    onClick={() => setTab(t.status)}
                  >
                    {t.label}
                    {n ? <span className="tabs__count">{n}</span> : null}
                  </button>
                )
              })}
            </div>
          ) : null}

          {goals.error ? <p className="form__error">{goals.error}</p> : null}

          {goals.loading && !goals.data ? null : !all.length ? (
            <div className="empty">
              <h2>Start with a goal</h2>
              <p>
                Describe something you want to understand, or paste the kind of exam questions you
                want to be able to answer. Lessons for it are organized under the goal.
              </p>
              <div className="empty__actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setCreating(true)}
                >
                  Create a goal
                </button>
                <button type="button" className="btn" onClick={() => void createSample()}>
                  Explore a sample goal
                </button>
              </div>
            </div>
          ) : !shown.length ? (
            <p className="muted empty--small">No {tab} goals.</p>
          ) : (
            <div className="goal-grid">
              {shown.map((g) => (
                <GoalCard
                  key={g.id}
                  goal={g}
                  onOpen={() => navigate({ page: 'goal', goalId: g.id })}
                />
              ))}
            </div>
          )}
        </div>
      </main>

      {creating ? (
        <GoalDialog
          onClose={() => setCreating(false)}
          onSubmit={async (v) => {
            const id = await window.api.goals.create({
              title: v.title,
              description: v.description,
              notes: v.notes.trim() ? v.notes : undefined
            })
            setCreating(false)
            navigate({ page: 'goal', goalId: id })
          }}
        />
      ) : null}
    </div>
  )
}

function GoalCard({ goal, onOpen }: { goal: GoalSummary; onOpen: () => void }): React.JSX.Element {
  const pct = goal.lessonCount
    ? Math.round((goal.completedLessonCount / goal.lessonCount) * 100)
    : 0
  const last = goal.lastOpenedAt
    ? `studied ${timeAgo(goal.lastOpenedAt)}`
    : `created ${timeAgo(goal.createdAt)}`
  return (
    <button type="button" className="goal-card" onClick={onOpen}>
      <h3>{goal.title}</h3>
      {goal.description ? <p className="goal-card__desc">{goal.description}</p> : null}
      <div className="goal-card__footer">
        <div
          className="progress"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Lessons completed"
        >
          <div className="progress__bar" style={{ width: `${pct}%` }} />
        </div>
        <div className="goal-card__meta">
          <span>
            {goal.lessonCount
              ? `${goal.completedLessonCount}/${plural(goal.lessonCount, 'lesson')} done`
              : 'No lessons yet'}
          </span>
          <span>{last}</span>
        </div>
      </div>
    </button>
  )
}

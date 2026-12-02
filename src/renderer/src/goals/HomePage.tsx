import { useState } from 'react'
import type { GoalStatus, GoalSummary } from '../../../shared/data'
import { isTestText } from '../../../shared/testMode'
import { TopBar } from '../components/TopBar'
import { timeAgo } from '../lib/format'
import { useLoad } from '../lib/useLoad'
import { useNav } from '../nav'
import { GoalActionsMenu } from './GoalActions'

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

  const all = goals.data ?? []
  const shown = all.filter((g) => g.status === tab)

  const createSample = async (): Promise<void> => {
    const id = await window.api.goals.createSample()
    navigate({ page: 'goal', goalId: id })
  }

  // Status filters only appear once there's something to filter.
  const counts = TABS.map((t) => all.filter((g) => g.status === t.status).length)
  const showTabs = counts[1] + counts[2] > 0

  return (
    <div className="page">
      <TopBar crumbs={[{ label: 'Goals' }]} />
      <main className="page__body">
        <div className="container container--narrow">
          <div className="home__head">
            <h1>Goals</h1>
            {all.length ? (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => navigate({ page: 'new-goal' })}
              >
                New goal
              </button>
            ) : null}
          </div>

          {showTabs ? (
            <div className="segmented" role="tablist" aria-label="Filter goals">
              {TABS.map((t, i) => (
                <button
                  key={t.status}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.status}
                  className="segmented__item"
                  onClick={() => setTab(t.status)}
                >
                  {t.label}
                  {counts[i] ? <span className="segmented__count">{counts[i]}</span> : null}
                </button>
              ))}
            </div>
          ) : null}

          {goals.error ? <p className="form__error">{goals.error}</p> : null}

          {goals.loading && !goals.data ? null : !all.length ? (
            <div className="empty">
              <h2>What do you want to learn?</h2>
              <p>Describe a topic or paste an exam question, and you get a plan of lessons.</p>
              <div className="empty__actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => navigate({ page: 'new-goal' })}
                >
                  Create a goal
                </button>
                <button type="button" className="btn" onClick={() => void createSample()}>
                  Try a sample
                </button>
              </div>
            </div>
          ) : !shown.length ? (
            <p className="muted empty--small">No {tab} goals.</p>
          ) : (
            <ul className="goal-list">
              {shown.map((g) => (
                <GoalRow
                  key={g.id}
                  goal={g}
                  onOpen={() => navigate({ page: 'goal', goalId: g.id })}
                  onChanged={goals.reload}
                />
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  )
}

function GoalRow({
  goal,
  onOpen,
  onChanged
}: {
  goal: GoalSummary
  onOpen: () => void
  onChanged: () => void
}): React.JSX.Element {
  const pct = goal.lessonCount
    ? Math.round((goal.completedLessonCount / goal.lessonCount) * 100)
    : 0
  const last = goal.lastOpenedAt
    ? `Studied ${timeAgo(goal.lastOpenedAt)}`
    : `Created ${timeAgo(goal.createdAt)}`
  return (
    <li className="goal-row">
      <button type="button" className="goal-row__main" onClick={onOpen}>
        <span className="goal-row__text">
          <span className="goal-row__title">
            {goal.title}
            {isTestText(goal.description) ? (
              <span className="chip goal-row__chip">Test</span>
            ) : null}
          </span>
          <span className="goal-row__meta">{last}</span>
        </span>
        <span className="goal-row__progress">
          {goal.lessonCount ? (
            <>
              <span className="goal-row__count">
                {goal.completedLessonCount}/{goal.lessonCount}
              </span>
              <span
                className="progress goal-row__bar"
                role="progressbar"
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Lessons completed"
              >
                <span className="progress__bar" style={{ width: `${pct}%` }} />
              </span>
            </>
          ) : (
            <span className="goal-row__count">Not planned</span>
          )}
        </span>
      </button>
      <GoalActionsMenu goal={goal} onChanged={onChanged} onDeleted={onChanged} />
    </li>
  )
}

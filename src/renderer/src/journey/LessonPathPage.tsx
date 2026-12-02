import { useEffect, useRef } from 'react'
import type { GoalDetail, LessonSummary } from '../../../shared/data'
import { TopBar } from '../components/TopBar'
import { timeAgo } from '../lib/format'
import { useLoad } from '../lib/useLoad'
import { useNav } from '../nav'
import { goalStats, hoursAndMinutes, type GoalStats } from './goalStats'
import './path.css'

/**
 * A goal's lessons as a path, top to bottom: finished lessons ticked off, the next one
 * highlighted (and scrolled into view), with progress and study statistics alongside.
 */
export function LessonPathPage({ goalId }: { goalId: string }): React.JSX.Element {
  const { navigate } = useNav()
  const goal = useLoad(() => window.api.goals.get(goalId), [goalId])
  const g = goal.data

  return (
    <div className="page">
      <TopBar crumbs={[{ label: 'Goals', to: { page: 'home' } }, { label: g?.title ?? '…' }]}>
        <button
          type="button"
          className="btn btn--small"
          onClick={() => navigate({ page: 'goal-manage', goalId })}
        >
          Manage goal
        </button>
      </TopBar>
      <main className="page__body">
        {goal.error ? <p className="form__error container">{goal.error}</p> : null}
        {!goal.loading && goal.data === null ? (
          <p className="muted container">This goal no longer exists.</p>
        ) : null}
        {g ? <PathView goal={g} /> : null}
      </main>
    </div>
  )
}

function PathView({ goal }: { goal: GoalDetail }): React.JSX.Element {
  const stats = goalStats(goal)
  const lessons = [...goal.lessons].sort((a, b) => a.position - b.position)
  return (
    <div className="path-layout">
      <section className="path-main" aria-label="Lessons">
        <header className="path-head">
          <h1>{goal.title}</h1>
          {goal.description ? <p className="path-head__desc">{goal.description}</p> : null}
        </header>
        {lessons.length ? (
          <>
            <ProgressBar stats={stats} />
            <LessonPath lessons={lessons} nextId={stats.next?.id ?? null} />
            {stats.next === null ? <Finished /> : null}
          </>
        ) : (
          <NoLessons goal={goal} />
        )}
      </section>
      <StatsSidebar goal={goal} stats={stats} />
    </div>
  )
}

function ProgressBar({ stats }: { stats: GoalStats }): React.JSX.Element {
  return (
    <div className="path-progress">
      <div className="path-progress__label">
        <span>
          <strong>{stats.completed}</strong> of {stats.total} lessons
        </span>
        <span className="path-progress__pct">{stats.percent}%</span>
      </div>
      <div
        className="path-progress__track"
        role="progressbar"
        aria-valuenow={stats.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Goal progress"
      >
        <div className="path-progress__fill" style={{ width: `${stats.percent}%` }} />
      </div>
    </div>
  )
}

function LessonPath({
  lessons,
  nextId
}: {
  lessons: LessonSummary[]
  nextId: string | null
}): React.JSX.Element {
  const { navigate } = useNav()
  const nextRef = useRef<HTMLLIElement>(null)

  // Bring the next lesson into view once, when the path first appears.
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const t = setTimeout(
      () =>
        nextRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }),
      250
    )
    return () => clearTimeout(t)
  }, [])

  return (
    <ol className="path">
      {lessons.map((l, i) => {
        const done = l.progress === 'completed'
        const isNext = l.id === nextId
        const open =
          l.status === 'ready' ? () => navigate({ page: 'lesson', lessonId: l.id }) : undefined
        return (
          <li
            key={l.id}
            ref={isNext ? nextRef : undefined}
            className={`path-step${done ? ' is-done' : ''}${isNext ? ' is-next' : ''}`}
            // Stagger the tick animation down the list.
            style={{ '--i': i } as React.CSSProperties}
          >
            <span className="path-step__node" aria-hidden>
              {done ? <CheckMark /> : i + 1}
            </span>
            {isNext ? (
              <div className="path-next">
                <span className="path-next__eyebrow">Up next · Lesson {i + 1}</span>
                <h2 className="path-next__title">{l.title}</h2>
                {l.objective ? <p className="path-next__objective">{l.objective}</p> : null}
                {open ? (
                  <button type="button" className="btn btn--primary" onClick={open}>
                    {l.progress === 'in_progress' ? 'Continue lesson' : 'Start lesson'}
                  </button>
                ) : (
                  <span className="path-next__pending">
                    This lesson hasn&apos;t been written yet.
                  </span>
                )}
              </div>
            ) : (
              <button
                type="button"
                className="path-step__body"
                onClick={open}
                disabled={!open}
                aria-label={`${l.title}${done ? ' (completed)' : ''}`}
              >
                <span className="path-step__title">{l.title}</span>
                {!done && l.objective ? (
                  <span className="path-step__objective">{l.objective}</span>
                ) : null}
                {!done && l.status === 'planned' ? (
                  <span className="path-step__tag">Not written yet</span>
                ) : null}
              </button>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function CheckMark(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden>
      <path
        className="path-check"
        d="M5 12.5l4.5 4.5L19 7.5"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function Finished(): React.JSX.Element {
  return (
    <div className="path-finished">
      <strong>Every lesson done.</strong> You&apos;ve completed this goal&apos;s plan. You can mark
      the goal completed from Manage goal, or ask the planner for more lessons.
    </div>
  )
}

function NoLessons({ goal }: { goal: GoalDetail }): React.JSX.Element {
  const { navigate } = useNav()
  const openPlan = async (): Promise<void> => {
    await window.api.plan.open(goal.id)
    navigate({ page: 'plan', goalId: goal.id })
  }
  return (
    <div className="empty">
      <h2>{goal.planStatus === 'planning' ? 'Your plan isn’t finished yet' : 'No lessons yet'}</h2>
      <p>The planner builds the lessons for this goal from what you already know.</p>
      <div className="empty__actions">
        <button type="button" className="btn btn--primary" onClick={() => void openPlan()}>
          {goal.planStatus === 'planning' ? 'Continue planning' : 'Plan lessons'}
        </button>
      </div>
    </div>
  )
}

function StatsSidebar({ goal, stats }: { goal: GoalDetail; stats: GoalStats }): React.JSX.Element {
  const { navigate } = useNav()
  const rows: { label: string; value: string; hint?: string }[] = [
    { label: 'Time studied', value: hoursAndMinutes(stats.totalSeconds) },
    { label: 'Lessons completed', value: `${stats.completed} / ${stats.total}` },
    { label: 'Completed this week', value: String(stats.completedThisWeek) },
    {
      label: 'Average per lesson',
      value: stats.avgSecondsPerLesson !== null ? hoursAndMinutes(stats.avgSecondsPerLesson) : '–'
    },
    {
      label: 'Estimated time left',
      value:
        stats.estimatedSecondsLeft !== null
          ? `~${hoursAndMinutes(stats.estimatedSecondsLeft)}`
          : '–',
      hint: 'Based on your average for finished lessons'
    },
    {
      label: 'Last studied',
      value: stats.lastStudiedAt !== null ? timeAgo(stats.lastStudiedAt) : 'Not yet'
    },
    { label: 'Started', value: new Date(stats.startedAt).toLocaleDateString() }
  ]
  return (
    <aside className="path-stats" aria-label="Statistics">
      <div className="path-ring" style={{ '--pct': stats.percent } as React.CSSProperties}>
        <span className="path-ring__value">{stats.percent}%</span>
        <span className="path-ring__label">complete</span>
      </div>
      <dl className="path-stats__list">
        {rows.map((r) => (
          <div key={r.label} className="path-stats__row" title={r.hint}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      <div className="path-stats__actions">
        {goal.planStatus !== 'none' ? (
          <button
            type="button"
            className="btn btn--small"
            onClick={() => navigate({ page: 'plan', goalId: goal.id })}
          >
            Lesson plan chat
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn--small"
          onClick={() => navigate({ page: 'goal-manage', goalId: goal.id })}
        >
          Materials &amp; settings
        </button>
      </div>
    </aside>
  )
}

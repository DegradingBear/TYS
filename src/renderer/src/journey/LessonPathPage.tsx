import { useEffect, useRef, useState } from 'react'
import type { GoalDetail, LessonSummary } from '../../../shared/data'
import { InlineEdit } from '../components/InlineEdit'
import { TopBar } from '../components/TopBar'
import { GoalActionsPanel } from '../goals/GoalActions'
import { timeAgo } from '../lib/format'
import { useLoad } from '../lib/useLoad'
import { useNav } from '../nav'
import { GoalEditChat } from './GoalEditChat'
import { goalStats, hoursAndMinutes, type GoalStats } from './goalStats'
import { LessonMenu } from './LessonMenu'
import './path.css'

/**
 * A goal's lessons as a path, top to bottom: finished lessons ticked off, the next one
 * highlighted (and scrolled into view), with progress and study statistics alongside.
 */
export function LessonPathPage({ goalId }: { goalId: string }): React.JSX.Element {
  const { navigate } = useNav()
  const goal = useLoad(() => window.api.goals.get(goalId), [goalId])
  const g = goal.data
  const { reload } = goal

  // Lessons change when the planner accepts or edits a plan, and when a lesson is written.
  useEffect(() => {
    const offPlan = window.api.plan.onEvent((ev) => {
      if (ev.goalId === goalId && (ev.type === 'changed' || ev.type === 'done')) reload()
    })
    const offWrite = window.api.lessons.onWriteEvent((ev) => {
      if (ev.type === 'done' || ev.type === 'error') reload()
    })
    return () => {
      offPlan()
      offWrite()
    }
  }, [goalId, reload])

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
        {g ? (
          <PathView goal={g} onChanged={reload} onDeleted={() => navigate({ page: 'home' })} />
        ) : null}
      </main>
    </div>
  )
}

interface GoalHandlers {
  onChanged: () => void
  onDeleted: () => void
}

function PathView({ goal, ...handlers }: { goal: GoalDetail } & GoalHandlers): React.JSX.Element {
  const stats = goalStats(goal)
  const lessons = [...goal.lessons].sort((a, b) => a.position - b.position)
  const [renaming, setRenaming] = useState(false)
  return (
    <div className="path-layout">
      <section className="path-main" aria-label="Lessons">
        <header className="path-head">
          {renaming ? (
            <InlineEdit
              className="path-head__rename"
              label="Goal title"
              value={goal.title}
              maxLength={300}
              onSave={(title) => window.api.goals.update(goal.id, { title })}
              onDone={() => {
                setRenaming(false)
                handlers.onChanged()
              }}
            />
          ) : (
            <h1>
              {goal.title}
              {goal.status !== 'active' ? (
                <span className={`chip chip--${goal.status} path-head__chip`}>
                  {goal.status === 'completed' ? 'Completed' : 'Archived'}
                </span>
              ) : null}
            </h1>
          )}
          {goal.description ? <p className="path-head__desc">{goal.description}</p> : null}
        </header>
        {lessons.length ? (
          <>
            <ProgressBar stats={stats} />
            <LessonPath
              lessons={lessons}
              nextId={stats.next?.id ?? null}
              onChanged={handlers.onChanged}
            />
            {stats.next === null ? <Finished /> : null}
          </>
        ) : (
          <NoLessons goal={goal} />
        )}
      </section>
      <aside className="path-side" aria-label="Goal">
        <StatsCard stats={stats} />
        <GoalCard goal={goal} {...handlers} onRename={() => setRenaming(true)} />
        <section className="path-card" aria-label="Edit this goal">
          <GoalEditChat goalId={goal.id} onChanged={handlers.onChanged} />
        </section>
      </aside>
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
  nextId,
  onChanged
}: {
  lessons: LessonSummary[]
  nextId: string | null
  onChanged: () => void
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
        // Planned lessons are written when first opened.
        const open = (): void => navigate({ page: 'lesson', lessonId: l.id })
        const menu = (
          <LessonMenu lesson={l} index={i} count={lessons.length} onChanged={onChanged} />
        )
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
                <div className="path-next__top">
                  <span className="path-next__eyebrow">Up next · Lesson {i + 1}</span>
                  {menu}
                </div>
                <h2 className="path-next__title">{l.title}</h2>
                {l.objective ? <p className="path-next__objective">{l.objective}</p> : null}
                <div className="path-next__actions">
                  <button type="button" className="btn btn--primary" onClick={open}>
                    {l.progress === 'in_progress' ? 'Continue lesson' : 'Start lesson'}
                  </button>
                  {l.status === 'planned' ? (
                    <span className="path-next__pending">Written for you when you open it.</span>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="path-step__row">
                <button
                  type="button"
                  className="path-step__body"
                  onClick={open}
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
                {menu}
              </div>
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
      <strong>Every lesson done.</strong> You&apos;ve completed this goal&apos;s plan. Mark the goal
      completed from the sidebar, or ask the planner for more lessons.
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

function StatsCard({ stats }: { stats: GoalStats }): React.JSX.Element {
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
    <section className="path-card path-stats" aria-label="Statistics">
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
    </section>
  )
}

/** Goal controls: rename, description, status, delete, plus links to the plan and materials. */
function GoalCard({
  goal,
  onRename,
  ...handlers
}: { goal: GoalDetail; onRename: () => void } & GoalHandlers): React.JSX.Element {
  const { navigate } = useNav()
  return (
    <section className="path-card" aria-label="Goal settings">
      <h2 className="path-card__title">Goal</h2>
      <GoalActionsPanel goal={goal} onRename={onRename} {...handlers} />
      <div className="path-card__links">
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
          Materials
        </button>
      </div>
    </section>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { GoalDetail, LessonSummary } from '../../../shared/data'
import { openWidget, plannerOwesReply } from '../../../shared/plan'
import { isTestText, TEST_KEYWORD } from '../../../shared/testMode'
import { InlineEdit } from '../components/InlineEdit'
import { TopBar } from '../components/TopBar'
import type { MenuItem } from '../components/Menu'
import { GoalActionsMenu } from '../goals/GoalActions'
import { FeedbackBox } from '../lesson/FeedbackBox'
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
export function LessonPathPage({
  goalId,
  feedbackFor
}: {
  goalId: string
  /** A lesson just marked complete, to ask for feedback on. */
  feedbackFor?: string
}): React.JSX.Element {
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
      <TopBar crumbs={[{ label: 'Goals', to: { page: 'home' } }, { label: g?.title ?? '…' }]} />
      <main className="page__body">
        {goal.error ? <p className="form__error container">{goal.error}</p> : null}
        {!goal.loading && goal.data === null ? (
          <p className="muted container">This goal no longer exists.</p>
        ) : null}
        {g ? (
          <PathView
            goal={g}
            feedbackFor={feedbackFor}
            onChanged={reload}
            onDeleted={() => navigate({ page: 'home' })}
          />
        ) : null}
      </main>
    </div>
  )
}

interface GoalHandlers {
  onChanged: () => void
  onDeleted: () => void
}

function PathView({
  goal,
  feedbackFor,
  ...handlers
}: { goal: GoalDetail; feedbackFor?: string } & GoalHandlers): React.JSX.Element {
  const { navigate } = useNav()
  const [feedbackDone, setFeedbackDone] = useState(false)
  const feedbackLesson = feedbackDone
    ? undefined
    : goal.lessons.find((l) => l.id === feedbackFor && l.progress === 'completed')
  const stats = goalStats(goal)
  const lessons = [...goal.lessons].sort((a, b) => a.position - b.position)
  const [renaming, setRenaming] = useState(false)
  const editOpen = useEditChatOpen(goal.id)
  // Descriptions made from the first prompt often just repeat the title.
  const description = goal.description.replaceAll(TEST_KEYWORD, '').trim()
  const showDescription =
    description && !goal.title.toLowerCase().includes(description.toLowerCase())
  const links: MenuItem[] = [
    { label: 'Materials', onSelect: () => navigate({ page: 'goal-manage', goalId: goal.id }) },
    ...(goal.planStatus !== 'none'
      ? [{ label: 'Lesson plan chat', onSelect: () => navigate({ page: 'plan', goalId: goal.id }) }]
      : [])
  ]
  return (
    <div className={`path-layout${lessons.length && editOpen.open ? '' : ' path-layout--solo'}`}>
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
            <div className="path-head__top">
              <h1>{goal.title}</h1>
              {isTestText(goal.description) ? (
                <span className="chip" title="Scripted: no AI calls">
                  Test
                </span>
              ) : null}
              {goal.status !== 'active' ? (
                <span className={`chip chip--${goal.status}`}>
                  {goal.status === 'completed' ? 'Completed' : 'Archived'}
                </span>
              ) : null}
              <GoalActionsMenu
                goal={goal}
                extra={links}
                onRename={() => setRenaming(true)}
                {...handlers}
              />
            </div>
          )}
          {showDescription ? <p className="path-head__desc">{description}</p> : null}
          {lessons.length ? <Progress stats={stats} /> : null}
        </header>
        {feedbackLesson ? (
          <div className="path-feedback">
            <FeedbackBox
              lessonId={feedbackLesson.id}
              lessonTitle={feedbackLesson.title}
              onDone={() => setFeedbackDone(true)}
            />
          </div>
        ) : null}
        {lessons.length ? (
          <>
            <LessonPath
              lessons={lessons}
              nextId={stats.next?.id ?? null}
              onChanged={handlers.onChanged}
            />
            {stats.next === null ? <Finished /> : null}
            {!editOpen.open ? (
              <button
                type="button"
                className="btn btn--small btn--ghost path-change"
                onClick={() => editOpen.set(true)}
                title="Add, skip or change lessons"
              >
                Change this plan
              </button>
            ) : null}
          </>
        ) : (
          <NoLessons goal={goal} />
        )}
      </section>
      {/* Without lessons there's nothing to change yet: planning happens in the plan chat. */}
      {lessons.length && editOpen.open ? (
        <aside className="path-side" aria-label="Change this plan">
          <GoalEditChat
            goalId={goal.id}
            onChanged={handlers.onChanged}
            onClose={() => editOpen.set(false)}
          />
        </aside>
      ) : null}
    </div>
  )
}

/**
 * Whether the "Change this plan" chat is open. It starts closed, unless the planner is
 * in the middle of an edit, waiting for the learner to pick an option, or needs a retry.
 */
function useEditChatOpen(goalId: string): { open: boolean; set: (open: boolean) => void } {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let current = true
    void window.api.plan.get(goalId).then((s) => {
      if (!current || !s || s.planStatus !== 'accepted') return
      if (s.busy || plannerOwesReply(s) || openWidget(s.items)) setOpen(true)
    })
    return () => {
      current = false
    }
  }, [goalId])
  return { open, set: setOpen }
}

/** One line of numbers plus a thin bar: the whole progress summary. */
function Progress({ stats }: { stats: GoalStats }): React.JSX.Element {
  const parts = [`${stats.completed} of ${stats.total} lessons`]
  if (stats.totalSeconds >= 60) parts.push(`${hoursAndMinutes(stats.totalSeconds)} studied`)
  if (stats.estimatedSecondsLeft !== null)
    parts.push(`about ${hoursAndMinutes(stats.estimatedSecondsLeft)} left`)
  return (
    <div className="path-progress">
      <p className="path-progress__label">{parts.join(' · ')}</p>
      <div
        className="progress"
        role="progressbar"
        aria-valuenow={stats.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Goal progress"
      >
        <div className="progress__bar" style={{ width: `${stats.percent}%` }} />
      </div>
    </div>
  )
}

/** Finished lessons beyond this many fold into one "N completed" row. */
const VISIBLE_DONE = 2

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
  const [showDone, setShowDone] = useState(false)

  // Bring the next lesson into view once, when the path first appears.
  useEffect(() => {
    const t = setTimeout(() => nextRef.current?.scrollIntoView({ block: 'nearest' }), 100)
    return () => clearTimeout(t)
  }, [])

  // Lessons finished in a row from the start fold away; later ones (done out of order) stay.
  let leadingDone = 0
  while (leadingDone < lessons.length && lessons[leadingDone].progress === 'completed')
    leadingDone++
  const folded = !showDone && leadingDone > VISIBLE_DONE ? leadingDone - VISIBLE_DONE : 0

  return (
    <ol className="path">
      {folded ? (
        <li className="path-step is-done path-step--fold">
          <span className="path-step__node" aria-hidden>
            <CheckMark />
          </span>
          <button type="button" className="path-fold" onClick={() => setShowDone(true)}>
            {folded} earlier lessons completed · <span className="path-fold__show">Show</span>
          </button>
        </li>
      ) : null}
      {lessons.slice(folded).map((l, j) => {
        const i = j + folded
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
          >
            <span className="path-step__node" aria-hidden>
              {done ? <CheckMark /> : i + 1}
            </span>
            {isNext ? (
              <div className="path-next">
                <div className="path-next__top">
                  <h2 className="path-next__title">{l.title}</h2>
                  {menu}
                </div>
                {l.objective ? <p className="path-next__objective">{l.objective}</p> : null}
                <button type="button" className="btn btn--primary" onClick={open}>
                  {l.progress === 'in_progress' ? 'Continue lesson' : 'Start lesson'}
                </button>
              </div>
            ) : (
              <div className="path-step__row">
                <button
                  type="button"
                  className="path-step__body"
                  onClick={open}
                  title={l.objective || undefined}
                  aria-label={`${l.title}${done ? ' (completed)' : ''}`}
                >
                  {l.title}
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
      <strong>Every lesson done.</strong> Ask for more lessons with Change this plan, or mark the
      goal completed from the ⋯ menu.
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
      <div className="empty__actions">
        <button type="button" className="btn btn--primary" onClick={() => void openPlan()}>
          {goal.planStatus === 'planning' ? 'Continue planning' : 'Plan lessons'}
        </button>
      </div>
    </div>
  )
}

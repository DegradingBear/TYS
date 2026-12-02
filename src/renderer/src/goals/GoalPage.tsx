import { useState } from 'react'
import type { GoalDetail, GoalStatus } from '../../../shared/data'
import { InlineEdit } from '../components/InlineEdit'
import { TopBar } from '../components/TopBar'
import { duration, plural } from '../lib/format'
import { useLoad } from '../lib/useLoad'
import { useNav } from '../nav'
import { GoalActionsMenu } from './GoalActions'
import { GoalMaterials } from './GoalMaterials'

const STATUS_LABEL: Record<GoalStatus, string> = {
  active: 'Active',
  completed: 'Completed',
  archived: 'Archived'
}

/** Manage a goal: its description, status and attached materials. Lessons live on the path page. */
export function GoalPage({ goalId }: { goalId: string }): React.JSX.Element {
  const { navigate } = useNav()
  const goal = useLoad(() => window.api.goals.get(goalId), [goalId])
  const [editingDescription, setEditingDescription] = useState(false)
  const g = goal.data

  return (
    <div className="page">
      <TopBar
        crumbs={[
          { label: 'Goals', to: { page: 'home' } },
          { label: g?.title ?? '…', to: { page: 'goal', goalId } },
          { label: 'Manage' }
        ]}
      />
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
                  <GoalActionsMenu
                    goal={g}
                    onChanged={goal.reload}
                    onDeleted={() => navigate({ page: 'home' })}
                  />
                </div>
                {editingDescription ? (
                  <InlineEdit
                    multiline
                    required={false}
                    label="Goal description"
                    value={g.description}
                    onSave={(description) => window.api.goals.update(goalId, { description })}
                    onDone={() => {
                      setEditingDescription(false)
                      goal.reload()
                    }}
                  />
                ) : (
                  <div className="goal-head__desc-row">
                    <p className="goal-head__desc">
                      {g.description || <span className="muted">No description.</span>}
                    </p>
                    <button
                      type="button"
                      className="btn btn--small"
                      onClick={() => setEditingDescription(true)}
                    >
                      Edit
                    </button>
                  </div>
                )}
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
                    onClick={() => navigate({ page: 'goal', goalId })}
                  >
                    View lessons
                  </button>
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
                </div>
              </section>

              <GoalMaterials goal={g} onChanged={goal.reload} />
            </>
          ) : null}
        </div>
      </main>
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

import { Menu } from '../components/Menu'
import { availableGoalActions, GOAL_ACTION_LABEL } from './goalActionList'
import { useGoalActions, type GoalActionTarget } from './useGoalActions'

interface GoalActionsProps {
  goal: GoalActionTarget
  onChanged: () => void
  onDeleted: () => void
  /** Rename inline instead of in the edit dialog. */
  onRename?: () => void
}

/** Goal actions behind a "⋯" menu (home cards, Manage page). */
export function GoalActionsMenu({ goal, ...handlers }: GoalActionsProps): React.JSX.Element {
  const actions = useGoalActions(goal, handlers)
  return (
    <>
      <Menu
        label={`Actions for "${goal.title}"`}
        items={availableGoalActions(goal.status).map((a) => ({
          label: GOAL_ACTION_LABEL[a],
          danger: a === 'delete',
          disabled: actions.pending,
          onSelect: () => actions.run(a)
        }))}
      />
      {actions.error ? <span className="form__error">{actions.error}</span> : null}
      {actions.dialogs}
    </>
  )
}

/** Goal actions as a list of buttons (lesson path sidebar). */
export function GoalActionsPanel({ goal, ...handlers }: GoalActionsProps): React.JSX.Element {
  const actions = useGoalActions(goal, handlers)
  return (
    <div className="goal-actions">
      {availableGoalActions(goal.status).map((a) => (
        <button
          key={a}
          type="button"
          className={
            a === 'delete' ? 'goal-actions__btn goal-actions__btn--danger' : 'goal-actions__btn'
          }
          disabled={actions.pending}
          onClick={() => actions.run(a)}
        >
          {GOAL_ACTION_LABEL[a]}
        </button>
      ))}
      {actions.error ? <p className="form__error">{actions.error}</p> : null}
      {actions.dialogs}
    </div>
  )
}

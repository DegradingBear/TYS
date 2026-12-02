import { Menu, type MenuItem } from '../components/Menu'
import { availableGoalActions, GOAL_ACTION_LABEL } from './goalActionList'
import { useGoalActions, type GoalActionTarget } from './useGoalActions'

interface GoalActionsProps {
  goal: GoalActionTarget
  onChanged: () => void
  onDeleted: () => void
  /** Rename inline instead of in the edit dialog. */
  onRename?: () => void
  /** Page-specific items shown above the goal actions (e.g. links to Materials). */
  extra?: MenuItem[]
}

/** Goal actions behind a "⋯" menu (home rows, lesson path header). */
export function GoalActionsMenu({
  goal,
  extra = [],
  ...handlers
}: GoalActionsProps): React.JSX.Element {
  const actions = useGoalActions(goal, handlers)
  return (
    <>
      <Menu
        label={`Actions for "${goal.title}"`}
        items={[
          ...extra,
          ...availableGoalActions(goal.status).map((a, i) => ({
            label: GOAL_ACTION_LABEL[a],
            separated: (i === 0 && extra.length > 0) || a === 'delete',
            danger: a === 'delete',
            disabled: actions.pending,
            onSelect: () => actions.run(a)
          }))
        ]}
      />
      {actions.error ? <span className="form__error">{actions.error}</span> : null}
      {actions.dialogs}
    </>
  )
}

import { TopBar } from '../components/TopBar'
import { useLoad } from '../lib/useLoad'
import { GoalMaterials } from './GoalMaterials'

/** A goal's materials. Everything else about a goal lives on its lesson path page. */
export function GoalPage({ goalId }: { goalId: string }): React.JSX.Element {
  const goal = useLoad(() => window.api.goals.get(goalId), [goalId])
  const g = goal.data

  return (
    <div className="page">
      <TopBar
        crumbs={[
          { label: 'Goals', to: { page: 'home' } },
          { label: g?.title ?? '…', to: { page: 'goal', goalId } },
          { label: 'Materials' }
        ]}
      />
      <main className="page__body">
        <div className="container container--narrow">
          {goal.error ? <p className="form__error">{goal.error}</p> : null}
          {!goal.loading && goal.data === null ? (
            <p className="muted">This goal no longer exists.</p>
          ) : null}
          {g ? <GoalMaterials goal={g} onChanged={goal.reload} /> : null}
        </div>
      </main>
    </div>
  )
}

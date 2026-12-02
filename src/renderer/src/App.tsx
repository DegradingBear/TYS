import { useMemo, useState } from 'react'
import { GoalPage } from './goals/GoalPage'
import { HomePage } from './goals/HomePage'
import { LessonPathPage } from './journey/LessonPathPage'
import { NewGoalPage } from './goals/NewGoalPage'
import { PlanPage } from './plan/PlanPage'
import { LessonPage } from './lesson/LessonPage'
import { NavContext, type Route } from './nav'
import { AppSettingsProvider } from './settings/AppSettingsProvider'

function App(): React.JSX.Element {
  const [route, setRoute] = useState<Route>({ page: 'home' })
  const nav = useMemo(() => ({ route, navigate: setRoute }), [route])

  return (
    <AppSettingsProvider>
      <NavContext.Provider value={nav}>
        {route.page === 'home' ? (
          <HomePage />
        ) : route.page === 'new-goal' ? (
          <NewGoalPage />
        ) : route.page === 'plan' ? (
          <PlanPage key={route.goalId} goalId={route.goalId} />
        ) : route.page === 'goal' ? (
          <LessonPathPage key={route.goalId} goalId={route.goalId} />
        ) : route.page === 'goal-manage' ? (
          <GoalPage key={route.goalId} goalId={route.goalId} />
        ) : (
          <LessonPage key={route.lessonId} lessonId={route.lessonId} />
        )}
      </NavContext.Provider>
    </AppSettingsProvider>
  )
}

export default App

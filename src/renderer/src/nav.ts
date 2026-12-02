import { createContext, useContext } from 'react'

export type Route =
  | { page: 'home' }
  | { page: 'new-goal' }
  /** The goal's lessons as a path, with progress and stats. */
  | { page: 'goal'; goalId: string }
  /** Edit the goal, its status and materials. */
  | { page: 'goal-manage'; goalId: string }
  | { page: 'plan'; goalId: string }
  | { page: 'lesson'; lessonId: string }

export interface Nav {
  route: Route
  navigate: (route: Route) => void
}

export const NavContext = createContext<Nav | null>(null)

export function useNav(): Nav {
  const nav = useContext(NavContext)
  if (!nav) throw new Error('useNav must be used inside NavContext')
  return nav
}

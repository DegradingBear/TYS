import { createContext, useContext } from 'react'

export type Route =
  | { page: 'home' }
  | { page: 'new-goal' }
  | { page: 'goal'; goalId: string }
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

import { createContext, useContext } from 'react'

export type Route =
  | { page: 'home' }
  | { page: 'new-goal' }
  /** The goal's lessons as a path, with progress and stats. */
  | {
      page: 'goal'
      goalId: string
      /** A lesson just marked complete: the path asks for feedback on it. */
      feedbackFor?: string
    }
  /** Edit the goal, its status and materials. */
  | { page: 'goal-manage'; goalId: string }
  | { page: 'plan'; goalId: string }
  | { page: 'lesson'; lessonId: string }

export interface Nav {
  route: Route
  navigate: (route: Route) => void
  /** Back/forward through the routes visited this session (⌘[ / ⌘], mouse buttons). */
  back: () => void
  forward: () => void
  canGoBack: boolean
  canGoForward: boolean
}

export const NavContext = createContext<Nav | null>(null)

export function useNav(): Nav {
  const nav = useContext(NavContext)
  if (!nav) throw new Error('useNav must be used inside NavContext')
  return nav
}

export const sameRoute = (a: Route, b: Route): boolean => JSON.stringify(a) === JSON.stringify(b)

/** The last route and the goal it belongs to, saved so the app reopens where it was. */
export interface SavedPlace {
  route: Route
  /** The route's goal (for lessons: the lesson's goal), so a deleted lesson falls back to it. */
  goalId: string | null
}

const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 100

/** Reads a saved place back, rejecting anything that isn't a well-formed route. */
export function parseSavedPlace(raw: string | null): SavedPlace | null {
  if (!raw) return null
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof v !== 'object' || v === null) return null
  const { route, goalId } = v as { route?: Record<string, unknown>; goalId?: unknown }
  if (typeof route !== 'object' || route === null) return null
  const place = (r: Route): SavedPlace => ({ route: r, goalId: id(goalId) ? goalId : null })
  switch (route.page) {
    case 'home':
    case 'new-goal':
      return place({ page: route.page })
    case 'goal':
    case 'goal-manage':
    case 'plan':
      return id(route.goalId) ? place({ page: route.page, goalId: route.goalId }) : null
    case 'lesson':
      return id(route.lessonId) ? place({ page: 'lesson', lessonId: route.lessonId }) : null
    default:
      return null
  }
}

/**
 * Where to open given a saved place: the place itself if what it shows still exists; for a
 * deleted lesson its goal's path; otherwise home.
 */
export async function resolveSavedPlace(
  place: SavedPlace | null,
  exists: { goal: (id: string) => Promise<boolean>; lesson: (id: string) => Promise<boolean> }
): Promise<Route> {
  const home: Route = { page: 'home' }
  if (!place) return home
  const { route, goalId } = place
  try {
    if (route.page === 'home' || route.page === 'new-goal') return route
    if (route.page === 'lesson') {
      if (await exists.lesson(route.lessonId)) return route
      return goalId && (await exists.goal(goalId)) ? { page: 'goal', goalId } : home
    }
    return (await exists.goal(route.goalId)) ? route : home
  } catch {
    return home
  }
}

import type { SearchResult } from '../../../shared/search'
import type { Route } from '../nav'

/** Where a result opens. */
export function routeFor(r: SearchResult): Route {
  switch (r.kind) {
    case 'goal':
      return { page: 'goal', goalId: r.goalId }
    case 'lesson':
    case 'chat':
      return r.lessonId
        ? { page: 'lesson', lessonId: r.lessonId }
        : { page: 'goal', goalId: r.goalId }
    case 'plan':
      return { page: 'plan', goalId: r.goalId }
    case 'material':
      return { page: 'goal-manage', goalId: r.goalId }
  }
}

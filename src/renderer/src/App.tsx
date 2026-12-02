import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GoalPage } from './goals/GoalPage'
import { HomePage } from './goals/HomePage'
import { LessonPathPage } from './journey/LessonPathPage'
import { NewGoalPage } from './goals/NewGoalPage'
import { PlanPage } from './plan/PlanPage'
import { LessonPage } from './lesson/LessonPage'
import {
  NavContext,
  parseSavedPlace,
  resolveSavedPlace,
  sameRoute,
  type Nav,
  type Route,
  type SavedPlace
} from './nav'
import { SearchContext } from './search/searchContext'
import { SearchPalette } from './search/SearchPalette'
import { AppSettingsProvider } from './settings/AppSettingsProvider'

/** Per-machine convenience, so it lives in localStorage rather than the database. */
const PLACE_KEY = 'tyss.lastPlace'
const MAX_HISTORY = 50

function savePlace(place: SavedPlace): void {
  try {
    localStorage.setItem(PLACE_KEY, JSON.stringify(place))
  } catch {
    // storage unavailable: the app just opens on Home next time
  }
}

function readPlace(): SavedPlace | null {
  try {
    return parseSavedPlace(localStorage.getItem(PLACE_KEY))
  } catch {
    return null
  }
}

interface History {
  back: Route[]
  current: Route
  forward: Route[]
}

function App(): React.JSX.Element {
  const [history, setHistory] = useState<History | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const route = history?.current ?? null

  // Reopen where the app was last time, if it still exists.
  useEffect(() => {
    let live = true
    void resolveSavedPlace(readPlace(), {
      goal: async (id) => (await window.api.goals.get(id)) !== null,
      lesson: async (id) => (await window.api.lessons.get(id)) !== null
    }).then((r) => {
      if (live) setHistory((h) => h ?? { back: [], current: r, forward: [] })
    })
    return () => {
      live = false
    }
  }, [])

  // Save every place visited. A lesson route doesn't name its goal, so look it up: the
  // goal is where to land if the lesson is deleted before next launch.
  const placeSeq = useRef(0)
  useEffect(() => {
    if (!route) return
    const n = ++placeSeq.current
    if (route.page !== 'lesson') {
      savePlace({ route, goalId: 'goalId' in route ? route.goalId : null })
      return
    }
    savePlace({ route, goalId: null })
    window.api.lessons
      .get(route.lessonId)
      .then((l) => {
        if (l && n === placeSeq.current) savePlace({ route, goalId: l.goalId })
      })
      .catch(() => {})
  }, [route])

  const navigate = useCallback((to: Route) => {
    setHistory((h) => {
      if (!h) return { back: [], current: to, forward: [] }
      if (sameRoute(h.current, to)) return h
      return { back: [...h.back, h.current].slice(-MAX_HISTORY), current: to, forward: [] }
    })
  }, [])
  const back = useCallback(() => {
    setHistory((h) =>
      h?.back.length
        ? {
            back: h.back.slice(0, -1),
            current: h.back[h.back.length - 1],
            forward: [h.current, ...h.forward]
          }
        : h
    )
  }, [])
  const forward = useCallback(() => {
    setHistory((h) =>
      h?.forward.length
        ? { back: [...h.back, h.current], current: h.forward[0], forward: h.forward.slice(1) }
        : h
    )
  }, [])

  // ⌘K / Ctrl+K search; ⌘[ / ⌘] and the mouse's back/forward buttons move through history.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
      const key = e.key.toLowerCase()
      if (key === 'k') {
        e.preventDefault()
        setSearchOpen(true)
      } else if (key === '[' || key === ']') {
        // Leave text fields their own shortcuts (indent/outdent in some editors).
        const t = e.target as HTMLElement | null
        if (t?.closest('input, textarea, [contenteditable="true"]')) return
        e.preventDefault()
        if (key === '[') back()
        else forward()
      }
    }
    const onMouse = (e: MouseEvent): void => {
      if (e.button === 3) back()
      else if (e.button === 4) forward()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mouseup', onMouse)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mouseup', onMouse)
    }
  }, [back, forward])

  const nav = useMemo<Nav | null>(
    () =>
      history && {
        route: history.current,
        navigate,
        back,
        forward,
        canGoBack: history.back.length > 0,
        canGoForward: history.forward.length > 0
      },
    [history, navigate, back, forward]
  )
  const openSearch = useCallback(() => setSearchOpen(true), [])

  // Blank for the moment it takes to check the saved place, rather than flashing Home.
  if (!nav || !route) return <AppSettingsProvider>{null}</AppSettingsProvider>

  return (
    <AppSettingsProvider>
      <NavContext.Provider value={nav}>
        <SearchContext.Provider value={openSearch}>
          {route.page === 'home' ? (
            <HomePage />
          ) : route.page === 'new-goal' ? (
            <NewGoalPage />
          ) : route.page === 'plan' ? (
            <PlanPage key={route.goalId} goalId={route.goalId} />
          ) : route.page === 'goal' ? (
            <LessonPathPage
              key={route.goalId}
              goalId={route.goalId}
              feedbackFor={route.feedbackFor}
            />
          ) : route.page === 'goal-manage' ? (
            <GoalPage key={route.goalId} goalId={route.goalId} />
          ) : (
            <LessonPage key={route.lessonId} lessonId={route.lessonId} />
          )}
          {searchOpen ? (
            <SearchPalette
              onClose={() => setSearchOpen(false)}
              onOpen={(to) => {
                setSearchOpen(false)
                navigate(to)
              }}
            />
          ) : null}
        </SearchContext.Provider>
      </NavContext.Provider>
    </AppSettingsProvider>
  )
}

export default App

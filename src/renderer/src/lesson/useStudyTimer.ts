import { useEffect } from 'react'

const TICK_SECONDS = 15
/** Stop counting after this long without mouse/keyboard/scroll activity. */
const IDLE_AFTER_MS = 5 * 60 * 1000

/**
 * Adds time to the lesson's `timeSpentSeconds` while the window is visible, focused and
 * the learner has been active recently.
 */
export function useStudyTimer(lessonId: string): void {
  useEffect(() => {
    let lastActivity = Date.now()
    let lastTick = Date.now()
    const active = (): boolean =>
      document.visibilityState === 'visible' &&
      document.hasFocus() &&
      Date.now() - lastActivity < IDLE_AFTER_MS

    const flush = (): void => {
      const now = Date.now()
      const seconds = (now - lastTick) / 1000
      lastTick = now
      if (seconds > 0 && active()) void window.api.lessons.addTime(lessonId, seconds)
    }
    const onActivity = (): void => {
      lastActivity = Date.now()
    }
    const events = ['mousemove', 'keydown', 'wheel', 'pointerdown'] as const
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))
    const timer = setInterval(flush, TICK_SECONDS * 1000)
    return () => {
      clearInterval(timer)
      flush()
      events.forEach((e) => window.removeEventListener(e, onActivity))
    }
  }, [lessonId])
}

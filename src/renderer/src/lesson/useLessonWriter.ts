import { useCallback, useEffect, useState } from 'react'
import type { LessonDetail } from '../../../shared/data'

export type WriterPhase = 'idle' | 'writing' | 'error' | 'done'

export interface LessonWriterState {
  phase: WriterPhase
  /** The lesson text so far (only what will be kept: research notes are dropped). */
  text: string
  /** What the writer is doing right now, e.g. 'Reading "Past paper 2023"'. */
  activity: string | null
  error: string | null
  start: () => void
  stop: () => void
}

export const INTERRUPTED_MESSAGE =
  'Writing was interrupted before the lesson was finished. Starting again writes it from the beginning.'

/**
 * Follows the lesson writer for one lesson, starting from what the database says about it
 * (write state, error and the draft streamed so far). On opening: joins a write in
 * progress; shows the draft and the error after a failed or interrupted write (the
 * learner chooses to retry); otherwise starts writing. `onDone` runs once it's saved.
 */
export function useLessonWriter(lesson: LessonDetail, onDone: () => void): LessonWriterState {
  const lessonId = lesson.id
  const [phase, setPhase] = useState<WriterPhase>('idle')
  const [text, setText] = useState(lesson.writeDraft ?? '')
  const [activity, setActivity] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    return window.api.lessons.onWriteEvent((ev) => {
      if (ev.lessonId !== lessonId) return
      switch (ev.type) {
        case 'delta':
          setPhase('writing')
          setText(ev.text)
          if (ev.text) setActivity(null)
          break
        case 'activity':
          setPhase('writing')
          setActivity(ev.label)
          break
        case 'done':
          setPhase('done')
          setActivity(null)
          onDone()
          break
        case 'error':
          setPhase('error')
          setActivity(null)
          setError(ev.message)
          break
      }
    })
  }, [lessonId, onDone])

  const start = useCallback(() => {
    setError(null)
    setText('')
    setActivity(null)
    setPhase('writing')
    window.api.lessons.write(lessonId).catch((e: unknown) => {
      setPhase('error')
      setError(e instanceof Error ? e.message : String(e))
    })
  }, [lessonId])

  // Only on opening (the stored state is a snapshot from then; events take over after).
  const initialState = lesson.writeState
  const initialError = lesson.writeError
  useEffect(() => {
    let live = true
    void window.api.lessons.writing(lessonId).then((running) => {
      if (!live) return
      if (running) {
        setPhase((p) => (p === 'idle' ? 'writing' : p))
      } else if (initialState === 'error' || initialState === 'interrupted') {
        setPhase('error')
        setError(
          initialState === 'error'
            ? (initialError ?? 'Writing this lesson failed.')
            : INTERRUPTED_MESSAGE
        )
      } else {
        start()
      }
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deliberately once per lesson
  }, [lessonId])

  const stop = useCallback(() => {
    void window.api.lessons.stopWriting(lessonId)
  }, [lessonId])

  return { phase, text, activity, error, start, stop }
}

import { useCallback } from 'react'
import type { LessonDetail } from '../../../shared/data'
import { Markdown } from '../markdown/Markdown'
import { useLoad } from '../lib/useLoad'
import { INTERRUPTED_MESSAGE, useLessonWriter } from './useLessonWriter'
import './lessonWriter.css'

/**
 * A lesson that hasn't been written yet: shows the planner's brief and writes the lesson
 * (streaming it in as it's written). `onWritten` runs once it has been saved.
 */
export function LessonWriting({
  lesson,
  position,
  onWritten
}: {
  lesson: LessonDetail
  position: string | null
  onWritten: () => void
}): React.JSX.Element {
  const spec = useLoad(() => window.api.lessons.spec(lesson.id), [lesson.id])
  const done = useCallback(() => onWritten(), [onWritten])
  const writer = useLessonWriter(lesson, done)
  const s = spec.data

  return (
    <article className="lesson__content lesson-writing">
      {position ? <p className="lesson__position">{position}</p> : null}
      {writer.text && writer.phase !== 'writing' ? (
        <p className="lesson-draft__note">
          Unfinished draft. It isn&apos;t saved as the lesson; writing again starts over.
        </p>
      ) : null}
      {writer.text ? (
        <div className={writer.phase === 'writing' ? undefined : 'lesson-draft'}>
          <Markdown content={writer.text} streaming={writer.phase === 'writing'} />
        </div>
      ) : (
        <header className="lesson-brief">
          <h1>{lesson.title}</h1>
          {s?.goal ? <p className="lesson-brief__why">{s.goal}</p> : null}
          {s?.objectives.length ? (
            <>
              <h2 className="lesson-brief__label">By the end you&apos;ll be able to</h2>
              <ul>
                {s.objectives.map((o, i) => (
                  <li key={i}>{o}</li>
                ))}
              </ul>
            </>
          ) : null}
        </header>
      )}

      <div className={`writer-status writer-status--${writer.phase}`} role="status">
        {writer.phase === 'writing' ? (
          <>
            <span className="writer-status__pulse" aria-hidden />
            <span className="writer-status__text">
              {writer.activity ?? (writer.text ? 'Writing your lesson…' : 'Preparing your lesson…')}
            </span>
            <button type="button" className="btn btn--small" onClick={writer.stop}>
              Stop
            </button>
          </>
        ) : writer.phase === 'error' ? (
          <>
            <span className="writer-status__text form__error">{writer.error}</span>
            <button type="button" className="btn btn--small btn--primary" onClick={writer.start}>
              {writer.error === INTERRUPTED_MESSAGE ? 'Start again' : 'Retry'}
            </button>
          </>
        ) : writer.phase === 'idle' ? (
          <>
            <span className="writer-status__text">This lesson hasn&apos;t been written yet.</span>
            <button type="button" className="btn btn--small btn--primary" onClick={writer.start}>
              Write this lesson
            </button>
          </>
        ) : null}
      </div>
    </article>
  )
}

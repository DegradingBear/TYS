import { useState } from 'react'

/** Optional feedback after finishing a lesson; the next lessons in the goal take it into account. */
export function FeedbackBox({
  lessonId,
  lessonTitle,
  onDone
}: {
  lessonId: string
  lessonTitle: string
  onDone: () => void
}): React.JSX.Element {
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  if (state === 'sent') {
    return (
      <div className="feedback feedback--sent">
        Thanks. The next lessons will adapt.
        <button type="button" className="link" onClick={onDone}>
          Close
        </button>
      </div>
    )
  }
  return (
    <form
      className="feedback"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        setState('sending')
        window.api.lessons.feedback(lessonId, text).then(
          () => setState('sent'),
          () => setState('error')
        )
      }}
    >
      <label htmlFor="lesson-feedback" className="feedback__label">
        How was “{lessonTitle}”?
      </label>
      <textarea
        id="lesson-feedback"
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Too fast, too easy, more examples… The next lessons adapt."
        maxLength={5000}
        autoFocus
      />
      {state === 'error' ? (
        <p className="form__error">Couldn&apos;t save your feedback. Try again.</p>
      ) : null}
      <div className="form__actions">
        <button type="button" className="btn btn--small" onClick={onDone}>
          Skip
        </button>
        <button
          type="submit"
          className="btn btn--small btn--primary"
          disabled={!text.trim() || state === 'sending'}
        >
          Send feedback
        </button>
      </div>
    </form>
  )
}

import { useState } from 'react'

/** Optional feedback after finishing a lesson; the next lessons in the goal take it into account. */
export function FeedbackBox({
  lessonId,
  onDone
}: {
  lessonId: string
  onDone: () => void
}): React.JSX.Element {
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  if (state === 'sent') {
    return (
      <div className="feedback feedback--sent">
        Thanks. The next lessons will take this into account.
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
      <label htmlFor="lesson-feedback">
        <strong>How was this lesson?</strong> <span className="muted">(optional)</span>
      </label>
      <p className="muted feedback__hint">
        Too fast, too easy, want more examples or practice? The next lessons will adapt.
      </p>
      <textarea
        id="lesson-feedback"
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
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

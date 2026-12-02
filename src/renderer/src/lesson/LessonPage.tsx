import { useEffect, useState } from 'react'
import { Markdown } from '../markdown/Markdown'
import { ChatPanel } from '../chat/ChatPanel'
import { ChatIcon } from '../chat/icons'
import { TopBar } from '../components/TopBar'
import { useLoad } from '../lib/useLoad'
import { useNav } from '../nav'
import { useStudyTimer } from './useStudyTimer'

const CHAT_OPEN_KEY = 'tyss.chatOpen'

function readChatOpen(): boolean {
  try {
    return localStorage.getItem(CHAT_OPEN_KEY) !== 'false'
  } catch {
    return true
  }
}

/** The lesson viewer: rendered lesson content, with the tutor chat in a collapsible side panel. */
export function LessonPage({ lessonId }: { lessonId: string }): React.JSX.Element {
  const { navigate } = useNav()
  const lesson = useLoad(() => window.api.lessons.get(lessonId), [lessonId])
  const l = lesson.data
  const goal = useLoad(
    () => (l ? window.api.goals.get(l.goalId) : Promise.resolve(null)),
    [l?.goalId]
  )
  const [chatOpen, setChatOpen] = useState(readChatOpen)

  useStudyTimer(lessonId)
  useEffect(() => {
    void window.api.lessons.opened(lessonId)
  }, [lessonId])

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_OPEN_KEY, String(chatOpen))
    } catch {
      // storage unavailable: the panel state just isn't remembered
    }
  }, [chatOpen])

  // ⌘J / Ctrl+J toggles the tutor.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        setChatOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const lessons = goal.data?.lessons ?? []
  const index = lessons.findIndex((x) => x.id === lessonId)
  const next = index >= 0 ? lessons.slice(index + 1).find((x) => x.status === 'ready') : undefined
  const completed = l?.progress === 'completed'

  const [askFeedback, setAskFeedback] = useState(false)
  const toggleComplete = async (): Promise<void> => {
    if (!l) return
    await window.api.lessons.setProgress(lessonId, completed ? 'in_progress' : 'completed')
    setAskFeedback(!completed)
    lesson.reload()
  }

  return (
    <div className={`lesson-layout${chatOpen ? ' lesson-layout--chat-open' : ''}`}>
      <div className="page lesson">
        <TopBar
          crumbs={[
            { label: 'Goals', to: { page: 'home' } },
            ...(l ? [{ label: l.goalTitle, to: { page: 'goal' as const, goalId: l.goalId } }] : []),
            { label: l?.title ?? '…' }
          ]}
        >
          {!chatOpen ? (
            <button
              type="button"
              className="lesson__ask"
              onClick={() => setChatOpen(true)}
              title="Open tutor (⌘J)"
            >
              <ChatIcon />
              Ask the tutor
            </button>
          ) : null}
        </TopBar>
        <main className="page__body">
          {lesson.error ? <p className="form__error">{lesson.error}</p> : null}
          {l?.contentMarkdown ? (
            <article className="lesson__content">
              {index >= 0 ? (
                <p className="lesson__position">
                  Lesson {index + 1} of {lessons.length}
                </p>
              ) : null}
              <Markdown content={l.contentMarkdown} />
              <footer className="lesson__footer">
                <button
                  type="button"
                  className={`btn${completed ? '' : ' btn--primary'}`}
                  onClick={() => void toggleComplete()}
                >
                  {completed ? '✓ Completed · undo' : 'Mark as complete'}
                </button>
                {next ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => navigate({ page: 'lesson', lessonId: next.id })}
                  >
                    Next: {next.title} →
                  </button>
                ) : null}
              </footer>
              {askFeedback ? (
                <FeedbackBox lessonId={lessonId} onDone={() => setAskFeedback(false)} />
              ) : null}
            </article>
          ) : l ? (
            <p className="muted lesson__content">This lesson hasn&apos;t been written yet.</p>
          ) : null}
        </main>
      </div>
      {/* Kept mounted while hidden so an in-progress reply keeps streaming. */}
      {l?.contentMarkdown ? (
        <div className="lesson-layout__chat" hidden={!chatOpen}>
          <ChatPanel key={lessonId} lessonId={lessonId} onClose={() => setChatOpen(false)} />
        </div>
      ) : null}
    </div>
  )
}

/** Optional feedback after finishing a lesson; the next lessons in the goal take it into account. */
function FeedbackBox({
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

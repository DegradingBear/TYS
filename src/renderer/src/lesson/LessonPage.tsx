import { useCallback, useEffect, useState } from 'react'
import { Markdown } from '../markdown/Markdown'
import { ChatPanel } from '../chat/ChatPanel'
import { ChatIcon } from '../chat/icons'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { TopBar } from '../components/TopBar'
import { useLoad } from '../lib/useLoad'
import { useNav } from '../nav'
import { FeedbackBox } from './FeedbackBox'
import { LessonWriting } from './LessonWriting'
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
  // Planned lessons are written when opened, so "Next" can point at one.
  const next = index >= 0 ? lessons[index + 1] : undefined
  const completed = l?.progress === 'completed'
  const position = index >= 0 ? `Lesson ${index + 1} of ${lessons.length}` : null

  const [askFeedback, setAskFeedback] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const toggleComplete = async (): Promise<void> => {
    if (!l || busy) return
    setBusy(true)
    try {
      await window.api.lessons.setProgress(lessonId, completed ? 'in_progress' : 'completed')
      // Write the next lesson in the background so it's ready when the learner gets there.
      if (!completed && next && next.status === 'planned') void window.api.lessons.write(next.id)
      setAskFeedback(!completed)
      lesson.reload()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const [confirmRewrite, setConfirmRewrite] = useState(false)
  const rewrite = async (): Promise<void> => {
    await window.api.lessons.rewrite(lessonId)
    setConfirmRewrite(false)
    lesson.reload()
  }

  const reloadLesson = lesson.reload
  const reloadGoal = goal.reload
  const written = useCallback(() => {
    reloadLesson()
    reloadGoal()
  }, [reloadLesson, reloadGoal])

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
              className="btn btn--small btn--ghost"
              onClick={() => setChatOpen(true)}
              title="Open tutor (⌘J)"
            >
              <ChatIcon />
              Tutor
              <span className="btn__kbd">⌘J</span>
            </button>
          ) : null}
        </TopBar>
        <main className="page__body">
          {lesson.error ? <p className="form__error">{lesson.error}</p> : null}
          {l?.contentMarkdown ? (
            <article className="lesson__content">
              {position ? <p className="lesson__position">{position}</p> : null}
              <Markdown content={l.contentMarkdown} />
              <footer className="lesson__footer">
                <button
                  type="button"
                  className={`btn${completed ? '' : ' btn--primary'}`}
                  onClick={() => void toggleComplete()}
                  title={completed ? 'Mark as not complete' : undefined}
                >
                  {completed ? '✓ Completed' : 'Mark as complete'}
                </button>
                {next ? (
                  <button
                    type="button"
                    className="btn"
                    title={next.title}
                    onClick={() => navigate({ page: 'lesson', lessonId: next.id })}
                  >
                    Next lesson →
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn--small btn--ghost lesson-rewrite"
                  disabled={busy}
                  onClick={() => setConfirmRewrite(true)}
                  title="Discard this lesson and write it again"
                >
                  Rewrite lesson
                </button>
              </footer>
              {actionError ? <p className="form__error">{actionError}</p> : null}
              {askFeedback ? (
                <FeedbackBox lessonId={lessonId} onDone={() => setAskFeedback(false)} />
              ) : null}
            </article>
          ) : l ? (
            <LessonWriting key={lessonId} lesson={l} position={position} onWritten={written} />
          ) : null}
        </main>
      </div>
      {confirmRewrite ? (
        <ConfirmDialog
          title="Rewrite this lesson?"
          confirmLabel="Rewrite"
          onConfirm={rewrite}
          onClose={() => setConfirmRewrite(false)}
        >
          <p>
            The current text is discarded and the lesson is written again, taking into account any
            feedback you&apos;ve left. Your progress and tutor chats are kept.
          </p>
        </ConfirmDialog>
      ) : null}
      {/* Kept mounted while hidden so an in-progress reply keeps streaming. */}
      {l?.contentMarkdown ? (
        <div className="lesson-layout__chat" hidden={!chatOpen}>
          <ChatPanel key={lessonId} lessonId={lessonId} onClose={() => setChatOpen(false)} />
        </div>
      ) : null}
    </div>
  )
}

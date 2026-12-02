import { useEffect, useMemo, useState } from 'react'
import type { LessonContext } from '../../../shared/chat'
import { Markdown } from '../markdown/Markdown'
import { ChatPanel } from '../chat/ChatPanel'
import { ChatIcon, GearIcon } from '../chat/icons'
import { useAppSettings } from '../settings/appSettings'

const CHAT_OPEN_KEY = 'tyss.chatOpen'

function readChatOpen(): boolean {
  try {
    return localStorage.getItem(CHAT_OPEN_KEY) !== 'false'
  } catch {
    return true
  }
}

/** The lesson viewer: rendered lesson content, with the tutor chat in a collapsible side panel. */
export function LessonPage({ title, markdown }: LessonContext): React.JSX.Element {
  const [chatOpen, setChatOpen] = useState(readChatOpen)
  const { openSettings } = useAppSettings()
  const lesson = useMemo(() => ({ title, markdown }), [title, markdown])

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

  return (
    <div className={`lesson-layout${chatOpen ? ' lesson-layout--chat-open' : ''}`}>
      <main className="lesson">
        <div className="lesson__toolbar">
          <span className="lesson__crumb">{title}</span>
          <div className="lesson__actions">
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
            <button
              type="button"
              className="icon-btn"
              onClick={openSettings}
              aria-label="Settings"
              title="Settings (⌘,)"
            >
              <GearIcon />
            </button>
          </div>
        </div>
        <article className="lesson__content">
          <Markdown content={markdown} />
        </article>
      </main>
      {/* Kept mounted while hidden so the conversation survives collapsing the panel. */}
      <div className="lesson-layout__chat" hidden={!chatOpen}>
        <ChatPanel lesson={lesson} onClose={() => setChatOpen(false)} />
      </div>
    </div>
  )
}

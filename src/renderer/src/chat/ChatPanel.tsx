import { API_MODEL_LABEL } from '../../../shared/chat'
import { IconButton } from '../components/IconButton'
import { timeAgo } from '../lib/format'
import { useAppSettings } from '../settings/appSettings'
import { Composer } from './Composer'
import { CloseIcon, NewChatIcon } from './icons'
import { MessageList } from './MessageList'
import { useLessonChat, type LessonChat } from './useLessonChat'

/** The tutor side panel for a lesson: conversation picker, messages and composer. */
export function ChatPanel({
  lessonId,
  onClose
}: {
  lessonId: string
  onClose: () => void
}): React.JSX.Element {
  // The provider is an app-wide setting (Settings dialog), not chosen per chat.
  const { settings, openSettings } = useAppSettings()
  const provider = settings?.provider ?? 'api'
  const chat = useLessonChat(lessonId)

  return (
    <aside className="chat" aria-label="Tutor chat">
      <ChatHeader chat={chat} onClose={onClose} />
      <MessageList
        messages={chat.messages}
        awaitingReply={chat.awaitingReply}
        onRetry={chat.retry}
        onSuggestion={chat.send}
      />
      {settings && provider === 'claude-code' && !settings.claudePath ? (
        <div className="chat__notice">
          Claude Code was not found on this computer. Install it, or switch to the API in Settings.
        </div>
      ) : null}
      <Composer busy={chat.busy} onSend={chat.send} onStop={chat.stop} />
      <button
        type="button"
        className="chat__footer"
        onClick={openSettings}
        title="Change the AI provider in Settings"
      >
        {provider === 'api' ? `${API_MODEL_LABEL} · Claude API` : 'Claude Code · your local login'}
      </button>
    </aside>
  )
}

function ChatHeader({
  chat,
  onClose
}: {
  chat: LessonChat
  onClose: () => void
}): React.JSX.Element {
  return (
    <header className="chat__header">
      <div className="chat__title">Tutor</div>
      {chat.chats.length ? (
        <select
          className="chat__history"
          value={chat.chatId ?? ''}
          onChange={(e) => chat.openChat(e.target.value || null)}
          disabled={chat.busy}
          aria-label="Conversation"
        >
          <option value="">New conversation</option>
          {chat.chats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title || 'Untitled'} · {timeAgo(c.updatedAt)}
            </option>
          ))}
        </select>
      ) : null}
      <div className="chat__header-actions">
        <IconButton
          label="New conversation"
          onClick={() => chat.openChat(null)}
          disabled={chat.busy || chat.chatId === null}
        >
          <NewChatIcon />
        </IconButton>
        <IconButton label="Close tutor" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>
    </header>
  )
}

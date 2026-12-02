import { useState } from 'react'
import type { SettingsUpdate, SettingsView } from '../../../shared/chat'

export function SettingsPanel({
  settings,
  update,
  onDone
}: {
  settings: SettingsView
  update: (u: SettingsUpdate) => Promise<void>
  onDone: () => void
}): React.JSX.Element {
  const [key, setKey] = useState('')

  return (
    <div className="chat-settings">
      <section>
        <h3>Claude API</h3>
        <p className="chat-settings__status">
          {settings.hasApiKey
            ? 'An API key is saved (encrypted with your system keychain).'
            : 'No key saved. The app will use ANTHROPIC_API_KEY if it is set.'}
        </p>
        <form
          className="chat-settings__row"
          onSubmit={(e) => {
            e.preventDefault()
            if (!key.trim()) return
            void update({ apiKey: key }).then(() => setKey(''))
          }}
        >
          <input
            type="password"
            placeholder="sk-ant-…"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-label="API key"
            autoComplete="off"
          />
          <button type="submit" disabled={!key.trim()}>
            Save
          </button>
          {settings.hasApiKey ? (
            <button type="button" onClick={() => void update({ apiKey: null })}>
              Remove
            </button>
          ) : null}
        </form>
      </section>
      <section>
        <h3>Claude Code (local)</h3>
        <p className="chat-settings__status">
          {settings.claudePath ? (
            <>
              Found at <code>{settings.claudePath}</code>. Uses the account you are logged in with
              in Claude Code.
            </>
          ) : (
            'Not found. Install Claude Code and log in with `claude`, then restart the app.'
          )}
        </p>
      </section>
      <button type="button" className="chat-settings__done" onClick={onDone}>
        Done
      </button>
    </div>
  )
}

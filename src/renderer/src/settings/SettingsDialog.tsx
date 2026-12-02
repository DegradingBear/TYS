import { useEffect, useState } from 'react'
import {
  API_MODEL_LABEL,
  type ProviderId,
  type SettingsUpdate,
  type SettingsView
} from '../../../shared/chat'
import { Modal } from '../components/Modal'

const PROVIDERS: { id: ProviderId; title: string; body: string }[] = [
  {
    id: 'claude-code',
    title: 'Claude Code (local)',
    body: 'Uses the Claude Code installed on this computer and the account it is logged in with, e.g. your Claude Pro plan.'
  },
  {
    id: 'api',
    title: 'Claude API',
    body: `${API_MODEL_LABEL} through the Claude API. Billed per token to the API key below.`
  }
]

type Update = (u: SettingsUpdate) => Promise<void>

/** App-level settings. Applies to every lesson and chat. */
export function SettingsDialog({
  settings,
  update,
  error,
  onClose
}: {
  settings: SettingsView
  update: Update
  error: string | null
  onClose: () => void
}): React.JSX.Element {
  return (
    <Modal title="Settings" onClose={onClose} className="settings">
      <ProviderSection settings={settings} update={update} />
      {settings.provider === 'claude-code' ? (
        <ClaudeCodeSection claudePath={settings.claudePath} />
      ) : (
        <ApiKeySection hasApiKey={settings.hasApiKey} update={update} />
      )}
      <LearnerProfileSection />
      {error ? (
        <p className="settings__error" role="alert">
          {error}
        </p>
      ) : null}
    </Modal>
  )
}

function ProviderSection({
  settings,
  update
}: {
  settings: SettingsView
  update: Update
}): React.JSX.Element {
  return (
    <section className="settings__section">
      <h3>AI provider</h3>
      <p className="settings__hint">Used by the tutor and the lesson planner everywhere.</p>
      <div className="settings__options" role="radiogroup" aria-label="AI provider">
        {PROVIDERS.map((p) => (
          <label
            key={p.id}
            className={`settings__option${settings.provider === p.id ? ' is-selected' : ''}`}
          >
            <input
              type="radio"
              name="provider"
              value={p.id}
              checked={settings.provider === p.id}
              onChange={() => void update({ provider: p.id })}
            />
            <span>
              <strong>{p.title}</strong>
              <span className="settings__option-body">{p.body}</span>
              {p.id === 'claude-code' && !settings.claudePath ? (
                <span className="settings__warn">Not found on this computer.</span>
              ) : null}
            </span>
          </label>
        ))}
      </div>
    </section>
  )
}

function ClaudeCodeSection({ claudePath }: { claudePath: string | null }): React.JSX.Element {
  return (
    <section className="settings__section">
      <h3>Claude Code</h3>
      <p className="settings__hint">
        {claudePath ? (
          <>
            Found at <code>{claudePath}</code>. Run <code>claude</code> and <code>/status</code> in
            a terminal to see which account it uses.
          </>
        ) : (
          'Install Claude Code and log in by running `claude` in a terminal, then restart the app.'
        )}
      </p>
    </section>
  )
}

function ApiKeySection({
  hasApiKey,
  update
}: {
  hasApiKey: boolean
  update: Update
}): React.JSX.Element {
  const [key, setKey] = useState('')
  return (
    <section className="settings__section">
      <h3>API key</h3>
      <p className="settings__hint">
        {hasApiKey
          ? 'A key is saved, encrypted with your system keychain.'
          : 'No key saved. The app will use ANTHROPIC_API_KEY if it is set. Create a key at platform.claude.com.'}
      </p>
      <form
        className="settings__row"
        onSubmit={(e) => {
          e.preventDefault()
          if (key.trim()) void update({ apiKey: key }).then(() => setKey(''))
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
        {hasApiKey ? (
          <button type="button" onClick={() => void update({ apiKey: null })}>
            Remove
          </button>
        ) : null}
      </form>
    </section>
  )
}

/** The app-wide "about me" document the tutor and planner read for every goal. */
function LearnerProfileSection(): React.JSX.Element {
  // null until loaded; `saved` is the last stored version, to enable Save only on change.
  const [text, setText] = useState<string | null>(null)
  const [saved, setSaved] = useState('')
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    void window.api.profile.get().then((t) => {
      setText(t)
      setSaved(t)
    })
  }, [])

  const save = async (): Promise<void> => {
    const value = text ?? ''
    try {
      await window.api.profile.set(value)
      setSaved(value)
      setStatus('Saved')
    } catch {
      setStatus('Could not save')
    }
  }

  return (
    <section className="settings__section">
      <h3>About you</h3>
      <p className="settings__hint">
        Your background, level and what you&apos;re studying for. The tutor and planner read this
        for every goal; lesson feedback may add short notes to it.
      </p>
      <textarea
        className="settings__textarea"
        rows={4}
        value={text ?? ''}
        disabled={text === null}
        onChange={(e) => {
          setText(e.target.value)
          setStatus(null)
        }}
        aria-label="About you"
        placeholder="e.g. Second-year engineering student. Comfortable with algebra, rusty on calculus. Prefer worked examples."
      />
      <div className="settings__row settings__row--end">
        {status ? (
          <span className="settings__saved" role="status">
            {status}
          </span>
        ) : null}
        <button
          type="button"
          disabled={text === null || text === saved}
          onClick={() => void save()}
        >
          Save
        </button>
      </div>
    </section>
  )
}

import { useEffect, useRef, useState } from 'react'
import {
  API_MODEL_LABEL,
  type ProviderId,
  type SettingsUpdate,
  type SettingsView
} from '../../../shared/chat'
import { CloseIcon } from '../chat/icons'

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

/** App-level settings. Applies to every lesson and chat. */
export function SettingsDialog({
  settings,
  update,
  error,
  onClose
}: {
  settings: SettingsView
  update: (u: SettingsUpdate) => Promise<void>
  error: string | null
  onClose: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const [key, setKey] = useState('')

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])

  return (
    <dialog
      ref={ref}
      className="settings"
      onClose={onClose}
      onClick={(e) => {
        // click on the backdrop closes
        if (e.target === e.currentTarget) ref.current?.close()
      }}
      aria-labelledby="settings-title"
    >
      <div className="settings__inner">
        <header className="settings__header">
          <h2 id="settings-title">Settings</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={() => ref.current?.close()}
            aria-label="Close settings"
          >
            <CloseIcon />
          </button>
        </header>

        <section className="settings__section">
          <h3>AI provider</h3>
          <p className="settings__hint">Used by the tutor in every lesson.</p>
          <div className="settings__options" role="radiogroup" aria-label="AI provider">
            {PROVIDERS.map((p) => {
              const unavailable = p.id === 'claude-code' && !settings.claudePath
              return (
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
                    {unavailable ? (
                      <span className="settings__warn">Not found on this computer.</span>
                    ) : null}
                  </span>
                </label>
              )
            })}
          </div>
        </section>

        {settings.provider === 'claude-code' ? (
          <section className="settings__section">
            <h3>Claude Code</h3>
            <p className="settings__hint">
              {settings.claudePath ? (
                <>
                  Found at <code>{settings.claudePath}</code>. Run <code>claude</code> and{' '}
                  <code>/status</code> in a terminal to see which account it uses.
                </>
              ) : (
                'Install Claude Code and log in by running `claude` in a terminal, then restart the app.'
              )}
            </p>
          </section>
        ) : (
          <section className="settings__section">
            <h3>API key</h3>
            <p className="settings__hint">
              {settings.hasApiKey
                ? 'A key is saved, encrypted with your system keychain.'
                : 'No key saved. The app will use ANTHROPIC_API_KEY if it is set. Create a key at platform.claude.com.'}
            </p>
            <form
              className="settings__row"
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
        )}

        <LearnerProfileSection />

        {error ? <p className="settings__error">{error}</p> : null}
      </div>
    </dialog>
  )
}

/** The app-wide "about me" document the tutor reads for every goal. */
function LearnerProfileSection(): React.JSX.Element {
  const [text, setText] = useState<string | null>(null)
  const [saved, setSaved] = useState('')
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    void window.api.profile.get().then((t) => {
      setText(t)
      setSaved(t)
    })
  }, [])

  return (
    <section className="settings__section">
      <h3>About you</h3>
      <p className="settings__hint">
        Your background, level and what you&apos;re studying for. The tutor reads this for every
        goal.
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
        placeholder="e.g. Second-year engineering student. Comfortable with algebra, rusty on calculus. Prefer worked examples."
      />
      <div className="settings__row settings__row--end">
        {status ? <span className="settings__saved">{status}</span> : null}
        <button
          type="button"
          disabled={text === null || text === saved}
          onClick={() =>
            void window.api.profile.set(text ?? '').then(() => {
              setSaved(text ?? '')
              setStatus('Saved')
            })
          }
        >
          Save
        </button>
      </div>
    </section>
  )
}

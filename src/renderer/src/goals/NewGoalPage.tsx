import { useEffect, useRef, useState, type DragEvent } from 'react'
import { isTestText } from '../../../shared/testMode'
import { TopBar } from '../components/TopBar'
import { fileSize } from '../lib/format'
import { useNav } from '../nav'

const EXAMPLES = [
  'Be able to pass this exam paper',
  'Understand the basics of options theory',
  'Learn group theory from first principles',
  'Read and understand a machine learning research paper',
  'Get comfortable with Bayesian statistics',
  'Answer A-level mechanics questions like these'
]
const ROTATE_MS = 3500

interface PickedFile {
  path: string
  name: string
  size: number
}

/** "What do you want to learn?": a free-text prompt plus files, which starts the lesson planner. */
export function NewGoalPage(): React.JSX.Element {
  const { navigate } = useNav()
  const [text, setText] = useState('')
  const [files, setFiles] = useState<PickedFile[]>([])
  const [example, setExample] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (text) return
    const t = setInterval(() => setExample((i) => (i + 1) % EXAMPLES.length), ROTATE_MS)
    return () => clearInterval(t)
  }, [text])

  const addFiles = (picked: PickedFile[]): void => {
    setFiles((fs) => {
      const seen = new Set(fs.map((f) => f.path))
      return [...fs, ...picked.filter((p) => p.path && !seen.has(p.path))]
    })
  }

  const pick = async (): Promise<void> => {
    const picked = await window.api.files.pick()
    const ok = picked.filter((f) => !f.tooLarge)
    if (ok.length < picked.length) setError('Files over 50 MB were skipped.')
    addFiles(ok)
  }

  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    setDragging(false)
    addFiles(
      [...e.dataTransfer.files].map((f) => ({
        path: window.api.files.pathFor(f),
        name: f.name,
        size: f.size
      }))
    )
  }

  const submit = async (): Promise<void> => {
    if (!text.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      const goalId = await window.api.goals.createFromPrompt({
        prompt: text,
        filePaths: files.map((f) => f.path)
      })
      navigate({ page: 'plan', goalId })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <TopBar crumbs={[{ label: 'Goals', to: { page: 'home' } }, { label: 'New goal' }]} />
      <main className="page__body">
        <div className="new-goal">
          <h1>What do you want to learn?</h1>
          <p className="muted">
            {isTestText(text)
              ? 'Test goal: every AI step is scripted, so nothing is sent to the AI.'
              : 'A planner asks about your background, then builds the lessons.'}
          </p>
          <div
            className={`prompt-box${dragging ? ' prompt-box--drag' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <div className="prompt-box__input">
              <textarea
                ref={ref}
                autoFocus
                rows={5}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit()
                }}
                aria-label="What do you want to learn?"
              />
              {!text ? (
                <span key={example} className="prompt-box__example" aria-hidden>
                  e.g. {EXAMPLES[example]}
                </span>
              ) : null}
            </div>
            {files.length ? (
              <ul className="file-chips">
                {files.map((f) => (
                  <li key={f.path} className="file-chip">
                    <span className="file-chip__name">{f.name}</span>
                    <span className="file-chip__size">{fileSize(f.size)}</span>
                    <button
                      type="button"
                      onClick={() => setFiles((fs) => fs.filter((x) => x.path !== f.path))}
                      aria-label={`Remove ${f.name}`}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="prompt-box__bar">
              <button
                type="button"
                className="btn btn--small btn--ghost"
                onClick={() => void pick()}
                title="Or drop files onto the box"
              >
                Attach files
              </button>

              <button
                type="button"
                className="btn btn--primary"
                disabled={!text.trim() || busy}
                onClick={() => void submit()}
                title="⌘↵"
              >
                {busy
                  ? files.length
                    ? 'Reading your files…'
                    : 'Starting…'
                  : isTestText(text)
                    ? 'Start test run'
                    : 'Start planning'}
              </button>
            </div>
          </div>
          {error ? <p className="form__error">{error}</p> : null}
        </div>
      </main>
    </div>
  )
}

import { useState, type ReactNode } from 'react'
import type { LessonSpec, SpectrumPoint } from '../../../shared/plan'

/** A left-to-right scale of starting points; the learner clicks where they are. */
export function Spectrum({
  data,
  interactive,
  onPick,
  children
}: {
  data: { question: string; points: SpectrumPoint[]; selected?: number }
  interactive: boolean
  onPick: (index: number) => void
  /** Shown at the bottom of the card (answering in your own words). */
  children?: ReactNode
}): React.JSX.Element {
  const [hover, setHover] = useState<number | null>(null)
  const active = hover ?? data.selected ?? null
  const n = data.points.length
  return (
    <div className={`spectrum${interactive ? ' spectrum--open' : ''}`}>
      <p className="spectrum__question">{data.question}</p>
      <div className="spectrum__track" role="radiogroup" aria-label={data.question}>
        <div className="spectrum__line" aria-hidden />
        {data.points.map((p, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={data.selected === i}
            disabled={!interactive}
            className={`spectrum__stop${data.selected === i ? ' is-selected' : ''}${active === i ? ' is-active' : ''}`}
            style={{ left: `${n === 1 ? 50 : (i / (n - 1)) * 100}%` }}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            onClick={() => onPick(i)}
            title={p.label}
          >
            <span className="spectrum__dot" />
          </button>
        ))}
      </div>
      <div className="spectrum__labels" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
        {data.points.map((p, i) => (
          <button
            key={i}
            type="button"
            disabled={!interactive}
            className={`spectrum__label${data.selected === i ? ' is-selected' : ''}${active === i ? ' is-active' : ''}`}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onClick={() => onPick(i)}
            tabIndex={-1}
          >
            {p.label}
          </button>
        ))}
      </div>
      <p className="spectrum__detail">{active !== null ? data.points[active].description : ''}</p>
      {children}
    </div>
  )
}

export function ChoiceWidget({
  data,
  interactive,
  onPick,
  children
}: {
  data: { question: string; options: string[]; selected?: number }
  interactive: boolean
  onPick: (index: number) => void
  /** Shown at the bottom of the card (answering in your own words). */
  children?: ReactNode
}): React.JSX.Element {
  return (
    <div className="choice">
      <p className="spectrum__question">{data.question}</p>
      <div className="choice__options">
        {data.options.map((o, i) => (
          <button
            key={i}
            type="button"
            disabled={!interactive}
            className={`choice__option${data.selected === i ? ' is-selected' : ''}`}
            onClick={() => onPick(i)}
          >
            {o}
          </button>
        ))}
      </div>
      {children}
    </div>
  )
}

/** A proposed plan: one row per lesson, expandable to the full brief. */
export function PlanCard({
  data,
  canAccept,
  onAccept,
  reply
}: {
  data: { summary: string; lessons: LessonSpec[] }
  canAccept: boolean
  onAccept: () => void
  /** "Ask for changes", or the form for them. */
  reply?: ReactNode
}): React.JSX.Element {
  return (
    <div className="plan-card">
      <div className="plan-card__head">
        <h3>{data.lessons.length} lessons</h3>
        {data.summary ? <p>{data.summary}</p> : null}
      </div>
      <ol className="plan-card__lessons">
        {data.lessons.map((l, i) => (
          <li key={i}>
            <details>
              <summary>
                <span className="plan-card__num">{i + 1}</span>
                <span className="plan-card__title">{l.title}</span>
              </summary>
              <div className="plan-card__body">
                <p>{l.goal}</p>
                <SpecList label="Builds on" items={l.prerequisites} />
                <SpecList label="Topics" items={l.topics} />
                <SpecList label="By the end you can" items={l.objectives} />
                {l.materials.length ? (
                  <SpecList label="Your materials" items={l.materials.map((m) => m.use)} />
                ) : null}
                {l.sources.length ? (
                  <div className="spec-list">
                    <span className="spec-list__label">Sources</span>
                    <ul>
                      {l.sources.map((s, j) => (
                        <li key={j}>
                          <a href={s.url} target="_blank" rel="noreferrer noopener">
                            {s.title || s.url}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </details>
          </li>
        ))}
      </ol>
      {canAccept || reply ? (
        <div className="plan-card__actions">
          {reply}
          {canAccept ? (
            <button type="button" className="btn btn--primary" onClick={onAccept}>
              Accept plan
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function SpecList({ label, items }: { label: string; items: string[] }): React.JSX.Element | null {
  if (!items.length) return null
  return (
    <div className="spec-list">
      <span className="spec-list__label">{label}</span>
      <ul>
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  )
}

import type { ConceptView } from '../../../shared/plan'

/**
 * The concept map the planner builds, from the goal's target concepts down to what the
 * learner already knows. A concept needed in several places is shown in full once.
 */
export function ConceptMap({ concepts }: { concepts: ConceptView[] }): React.JSX.Element {
  const byId = new Map(concepts.map((c) => [c.id, c]))
  const shown = new Set<string>()
  const roots = concepts.filter((c) => c.isTarget)
  const orphans = concepts.filter(
    (c) => !c.isTarget && !concepts.some((p) => p.prereqIds.includes(c.id))
  )
  const known = concepts.filter((c) => c.known).length

  const node = (c: ConceptView, path: string): React.JSX.Element => {
    const repeat = shown.has(c.id)
    shown.add(c.id)
    const children = repeat
      ? []
      : c.prereqIds.map((id) => byId.get(id)).filter((x): x is ConceptView => !!x)
    return (
      <li
        key={path}
        className={`cmap__node${c.known ? ' is-known' : ''}${c.isTarget ? ' is-target' : ''}`}
      >
        <div className="cmap__label" title={c.why || undefined}>
          <span className="cmap__title">{c.title}</span>
          {c.known ? <span className="cmap__tag">known</span> : null}
          {repeat ? <span className="cmap__tag">see above</span> : null}
          {!repeat && !c.known && !c.prereqIds.length ? (
            <span className="cmap__dot" aria-label="not expanded yet" />
          ) : null}
        </div>
        {children.length ? <ul>{children.map((ch) => node(ch, `${path}/${ch.id}`))}</ul> : null}
      </li>
    )
  }

  return (
    <aside className="cmap" aria-label="Concept map">
      <div className="cmap__head">
        <h3>Concept map</h3>
        <span className="muted">
          {concepts.length} concepts · {known} already known
        </span>
      </div>
      <p className="cmap__hint muted">Working backwards: each concept lists what it needs first.</p>
      <ul className="cmap__tree">
        <li className="cmap__goal">
          <div className="cmap__label">
            <span className="cmap__title">Your goal</span>
          </div>
          <ul>{roots.map((c) => node(c, c.id))}</ul>
        </li>
        {orphans.filter((c) => !c.isTarget).map((c) => node(c, `o/${c.id}`))}
      </ul>
    </aside>
  )
}

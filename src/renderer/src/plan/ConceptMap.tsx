import { buildConceptTree, type ConceptTreeNode } from '../../../shared/conceptTree'
import type { ConceptView } from '../../../shared/plan'

/**
 * The concept map the planner builds, from the goal's target concepts down to what the
 * learner already knows. A concept needed in several places is shown in full once.
 */
export function ConceptMap({ concepts }: { concepts: ConceptView[] }): React.JSX.Element {
  const tree = buildConceptTree(concepts)
  const targets = tree.filter((n) => n.concept.isTarget)
  const detached = tree.filter((n) => !n.concept.isTarget)
  const known = concepts.filter((c) => c.known).length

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
          <ul>
            {targets.map((n) => (
              <ConceptNode key={n.concept.id} node={n} path={n.concept.id} />
            ))}
          </ul>
        </li>
        {detached.map((n) => (
          <ConceptNode key={n.concept.id} node={n} path={`d/${n.concept.id}`} />
        ))}
      </ul>
    </aside>
  )
}

function ConceptNode({ node, path }: { node: ConceptTreeNode; path: string }): React.JSX.Element {
  const c = node.concept
  const unexpanded = !node.repeat && !c.known && !c.prereqIds.length
  return (
    <li className={`cmap__node${c.known ? ' is-known' : ''}${c.isTarget ? ' is-target' : ''}`}>
      <div className="cmap__label" title={c.why || undefined}>
        <span className="cmap__title">{c.title}</span>
        {c.known ? <span className="cmap__tag">known</span> : null}
        {node.repeat ? <span className="cmap__tag">see above</span> : null}
        {unexpanded ? <span className="cmap__dot" aria-label="not expanded yet" /> : null}
      </div>
      {node.children.length ? (
        <ul>
          {node.children.map((child) => (
            <ConceptNode
              key={`${path}/${child.concept.id}`}
              node={child}
              path={`${path}/${child.concept.id}`}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

import type { ConceptView } from './plan'

export interface ConceptTreeNode {
  concept: ConceptView
  /** Already shown in full earlier in the tree (a concept needed in several places). */
  repeat: boolean
  children: ConceptTreeNode[]
}

/**
 * The concept map as a tree for display: from the goal's target concepts down through
 * their prerequisites, each concept expanded once (later occurrences are `repeat`).
 * Concepts no target reaches (e.g. their parent was removed) are added as extra roots.
 */
export function buildConceptTree(concepts: ConceptView[]): ConceptTreeNode[] {
  const byId = new Map(concepts.map((c) => [c.id, c]))
  const expanded = new Set<string>()
  const walk = (c: ConceptView): ConceptTreeNode => {
    if (expanded.has(c.id)) return { concept: c, repeat: true, children: [] }
    expanded.add(c.id)
    const children = c.prereqIds
      .map((id) => byId.get(id))
      .filter((x): x is ConceptView => !!x)
      .map(walk)
    return { concept: c, repeat: false, children }
  }
  const roots = concepts.filter((c) => c.isTarget).map(walk)
  for (const c of concepts) if (!expanded.has(c.id)) roots.push(walk(c))
  return roots
}

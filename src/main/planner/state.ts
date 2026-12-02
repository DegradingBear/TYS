/**
 * Pure helpers that render the planner's view of a goal (see prompts/planner/state.md).
 */
import { buildConceptTree, type ConceptTreeNode } from '../../shared/conceptTree'
import type { ConceptView, LessonSpec, PlanItem } from '../../shared/plan'
import type { MaterialView } from '../../shared/data'
import type { PlanLessonView } from '../db/planRepo'

/** How many materials to list by name in the planner's state; the rest are searchable. */
const MATERIALS_LISTED = 30

export type PlanStage = 1 | 2 | 4 | 5

/**
 * Which stage of the process the planner is in, from what has happened so far. Once a
 * plan is accepted (and no new draft is pending) the planner edits the goal directly.
 */
export function planStage(items: PlanItem[], hasDraft: boolean, accepted = false): PlanStage {
  if (hasDraft) return 4
  if (accepted) return 5
  const picked = items.some((i) => i.kind === 'spectrum' && i.data.selected !== undefined)
  return picked ? 2 : 1
}

export const STAGE_TEXT: Record<PlanStage, string> = {
  1: 'Stage 1: find the starting point. Answer anything the learner asked, then offer the starting-point spectrum (or offer it again if their reply changes the picture).',
  2: 'Stage 2 then 3: the learner has chosen a starting point. Build the concept map working backwards from the goal (continue from the map below if one exists), then group it into lessons and propose the plan.',
  4: 'Stage 4: a plan has been proposed. Respond to the learner: revise the map and propose the full revised plan if they want changes, or just answer if they asked a question.',
  5: 'Stage 5: edit the goal. The plan was accepted and the lessons below are live. Respond to the learner’s latest message by editing the goal and lessons directly with the edit tools (smallest change that does what they asked), or just answer if they asked a question.'
}

export function renderConversation(items: PlanItem[]): string {
  const lines: string[] = []
  for (const item of items) {
    const who = item.role === 'user' ? 'Learner' : 'You'
    switch (item.kind) {
      case 'text':
        lines.push(`${who}: ${item.content}`)
        break
      case 'spectrum': {
        const pts = item.data.points.map((p, i) => `  ${i + 1}. ${p.label}: ${p.description}`)
        lines.push(`You offered a starting-point scale: ${item.data.question}\n${pts.join('\n')}`)
        break
      }
      case 'choice':
        lines.push(`You asked: ${item.data.question} Options: ${item.data.options.join(' | ')}`)
        break
      case 'plan':
        lines.push(
          `You proposed a ${item.data.lessons.length}-lesson plan (the current draft is below if not yet replaced).`
        )
        break
      case 'activity':
        break
    }
  }
  return lines.join('\n\n') || '(nothing yet)'
}

/** The concept map as an indented outline from the targets down, with ids. */
export function renderConceptMap(concepts: ConceptView[]): string {
  if (!concepts.length) return '(empty)'
  const lines: string[] = []
  const walk = (node: ConceptTreeNode, depth: number): void => {
    const c = node.concept
    const pad = '  '.repeat(depth)
    const flags = c.known ? ' [known]' : ''
    if (node.repeat) {
      lines.push(`${pad}- ${c.title} (${c.id})${flags} (expanded above)`)
      return
    }
    const leaf = !c.known && !c.prereqIds.length ? ' [not expanded yet]' : ''
    lines.push(`${pad}- ${c.title} (${c.id})${flags}${leaf}${c.why ? `: ${c.why}` : ''}`)
    node.children.forEach((child) => walk(child, depth + 1))
  }
  buildConceptTree(concepts).forEach((root) => walk(root, 0))
  return lines.join('\n')
}

export function renderMaterials(materials: MaterialView[]): string {
  if (!materials.length) return '(none attached)'
  const shown = materials.slice(0, MATERIALS_LISTED).map((m) => {
    const bits = [
      m.description || 'no description yet',
      m.pageCount ? `${m.pageCount} pages` : null
    ]
    return `- ${m.id} · ${m.name}: ${bits.filter(Boolean).join(', ')}${m.hasText ? '' : ' (no readable text)'}`
  })
  const more = materials.length - shown.length
  return [
    `${materials.length} attached. Not included here: use the materials tools to search and read them.`,
    ...shown,
    ...(more > 0 ? [`… and ${more} more (use search_materials).`] : [])
  ].join('\n')
}

export function renderDraft(draft: LessonSpec[] | null): string {
  return draft ? JSON.stringify(draft, null, 2) : '(none yet)'
}

const PROGRESS_TEXT: Record<PlanLessonView['progress'], string> = {
  not_started: 'not started',
  in_progress: 'IN PROGRESS: only the title can change',
  completed: 'COMPLETED: only the title can change'
}

/** The goal's current lessons with ids and briefs, for editing (stage 5). */
export function renderLessons(lessons: PlanLessonView[]): string {
  if (!lessons.length) return '(none yet)'
  return lessons
    .map((l, i) => {
      const status = l.status === 'ready' ? 'written' : 'not written yet'
      const brief = [
        l.spec.goal ? `Goal: ${clip(l.spec.goal, 200)}` : null,
        l.spec.topics.length ? `Topics: ${l.spec.topics.join('; ')}` : null
      ].filter(Boolean)
      return [
        `${i + 1}. ${l.title} (id ${l.id}; ${status}; ${PROGRESS_TEXT[l.progress]})`,
        ...brief.map((b) => `   ${b}`)
      ].join('\n')
    })
    .join('\n')
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

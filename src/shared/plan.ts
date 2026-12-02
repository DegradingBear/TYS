// Lesson-planning data shared by the main process and the renderer.

/** The planner's brief for one lesson; the lesson writer turns it into a full lesson. */
export interface LessonSpec {
  title: string
  /** Why the learner needs this lesson, tied to later lessons and the overall goal. */
  goal: string
  prerequisites: string[]
  /** Concepts taught, in teaching order. */
  topics: string[]
  /** What the learner can do afterwards. */
  objectives: string[]
  /** Attached materials relevant to this lesson. */
  materials: { materialId: string; use: string }[]
  /** Web pages the planner found useful. */
  sources: { title: string; url: string }[]
}

export interface SpectrumPoint {
  label: string
  description: string
}

export type PlanItem =
  | PlanItemBase<'text', null>
  | PlanItemBase<'activity', null>
  | PlanItemBase<'spectrum', { question: string; points: SpectrumPoint[]; selected?: number }>
  | PlanItemBase<'choice', { question: string; options: string[]; selected?: number }>
  | PlanItemBase<'plan', { summary: string; lessons: LessonSpec[] }>

interface PlanItemBase<K extends string, D> {
  id: string
  role: 'user' | 'assistant'
  kind: K
  content: string
  data: D
  createdAt: number
}

export interface ConceptView {
  id: string
  title: string
  why: string
  /** Needed directly for the goal. */
  isTarget: boolean
  /** The learner already understands it. */
  known: boolean
  /** Ids of concepts this one needs first. */
  prereqIds: string[]
}

export type PlanStatus = 'none' | 'planning' | 'accepted'

export interface PlanState {
  goalId: string
  goalTitle: string
  planStatus: PlanStatus
  items: PlanItem[]
  concepts: ConceptView[]
  /** The latest proposed plan, until accepted. */
  draft: LessonSpec[] | null
  /** The planner is working right now. */
  busy: boolean
  /** Outcome of the latest planner run (see PlanRunState). */
  run: { state: PlanRunState; error: string | null }
}

/**
 * idle: never run. running: in progress. done: finished its turn. error: failed.
 * interrupted: stopped by the learner, or the app quit mid-run.
 */
export type PlanRunState = 'idle' | 'running' | 'done' | 'error' | 'interrupted'

/**
 * The widget the learner can answer right now: the newest non-activity item, if it's an
 * unanswered spectrum or choice. Older or answered widgets can't be picked.
 */
export function openWidget(items: PlanItem[]): PlanItem | null {
  const last = [...items].reverse().find((i) => i.kind !== 'activity')
  if (!last || (last.kind !== 'spectrum' && last.kind !== 'choice')) return null
  return last.data.selected === undefined ? last : null
}

/**
 * Whether the planner owes the learner a reply (so the UI should offer Resume): the last
 * run failed or was interrupted, or the learner's message is the newest thing in the chat.
 */
export function plannerOwesReply(state: Pick<PlanState, 'busy' | 'run' | 'items'>): boolean {
  if (state.busy) return false
  if (state.run.state === 'error' || state.run.state === 'interrupted') return true
  const last = [...state.items].reverse().find((i) => i.kind !== 'activity')
  return last?.role === 'user'
}

/** What the learner sends: typed text, or a click on a spectrum/choice widget. */
export interface PlanReply {
  text?: string
  pick?: { itemId: string; index: number }
}

export type PlanEvent =
  | { goalId: string; type: 'changed' }
  /** The full text so far of the assistant message `itemId` (already saved, possibly partially). */
  | { goalId: string; type: 'delta'; itemId: string; text: string }
  | { goalId: string; type: 'done' }
  | { goalId: string; type: 'error'; message: string }

export interface NewGoalFromPrompt {
  prompt: string
  /** Absolute paths of files to attach (from the file picker or drag and drop). */
  filePaths: string[]
}

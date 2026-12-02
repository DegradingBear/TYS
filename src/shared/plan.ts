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
}

/** What the learner sends: typed text, or a click on a spectrum/choice widget. */
export interface PlanReply {
  text?: string
  pick?: { itemId: string; index: number }
}

export type PlanEvent =
  | { goalId: string; type: 'changed' }
  | { goalId: string; type: 'delta'; text: string }
  | { goalId: string; type: 'done' }
  | { goalId: string; type: 'error'; message: string }

export interface NewGoalFromPrompt {
  prompt: string
  /** Absolute paths of files to attach (from the file picker or drag and drop). */
  filePaths: string[]
}

// Data shapes passed between the main process and the renderer.

export type GoalStatus = 'active' | 'completed' | 'archived'
export type LessonStatus = 'planned' | 'ready'
export type LessonProgress = 'not_started' | 'in_progress' | 'completed'

export interface GoalSummary {
  id: string
  title: string
  description: string
  status: GoalStatus
  /** Lesson planning: none yet, chat in progress, or a plan was accepted. */
  planStatus: 'none' | 'planning' | 'accepted'
  createdAt: number
  updatedAt: number
  lessonCount: number
  completedLessonCount: number
  /** Most recent time any lesson in the goal was opened. */
  lastOpenedAt: number | null
}

export interface MaterialView {
  id: string
  kind: 'text' | 'file'
  name: string
  /** What the material is, e.g. "Past paper 2023". */
  description: string
  /** First few hundred characters of the text, if any. */
  preview: string | null
  /** Text is available to the AI (pasted, or extracted from the file). */
  hasText: boolean
  mimeType: string | null
  sizeBytes: number | null
  pageCount: number | null
  createdAt: number
}

export interface LessonSummary {
  id: string
  goalId: string
  position: number
  title: string
  objective: string
  status: LessonStatus
  progress: LessonProgress
  lastOpenedAt: number | null
  timeSpentSeconds: number
  completedAt: number | null
  /** The lesson writer's latest run on this lesson ('running' while being written). */
  writeState: LessonWriteState
}

/**
 * idle: never written by the writer. running: being written now. done: written. error:
 * the last write failed (see writeError). interrupted: stopped, or the app quit mid-write.
 */
export type LessonWriteState = 'idle' | 'running' | 'done' | 'error' | 'interrupted'

export interface GoalDetail extends GoalSummary {
  materials: MaterialView[]
  lessons: LessonSummary[]
}

export interface LessonDetail extends LessonSummary {
  goalTitle: string
  contentMarkdown: string | null
  generatedWith: string | null
  /** Why the last write failed, when writeState is 'error'. */
  writeError: string | null
  /** Text streamed so far by a write that is running or was interrupted (not the lesson). */
  writeDraft: string | null
}

export interface ChatSummary {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
}

export interface StoredMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  provider: string | null
  model: string | null
  createdAt: number
}

export interface NewGoalInput {
  title: string
  description: string
  /** Optional pasted text (example questions, notes) saved as a text material. */
  notes?: string
}

export interface MaterialUpdate {
  name?: string
  description?: string
}

/** A file just attached, for the follow-up "describe these files" step. */
export interface AttachedFile {
  id: string
  name: string
  pageCount: number | null
  hasText: boolean
}

/** A file that wasn't attached, and why (e.g. "larger than 50 MB"). */
export interface SkippedFile {
  name: string
  reason: string
}

export interface AttachResult {
  attached: AttachedFile[]
  skipped: SkippedFile[]
}

export interface GoalUpdate {
  title?: string
  description?: string
  status?: GoalStatus
}

export interface NewLessonInput {
  title: string
  objective?: string
  contentMarkdown?: string | null
  generatedWith?: string | null
  /** Insert at this position (0-based); defaults to the end. */
  position?: number
}

/** Progress of the lesson writer on one lesson (sent on the 'lessons:writeEvent' channel). */
export type LessonWriteEvent =
  /** The full lesson text so far (text written before a research step is dropped). */
  | { lessonId: string; type: 'delta'; text: string }
  /** The writer is researching, e.g. 'Reading "Past paper 2023", pages 3-4'. */
  | { lessonId: string; type: 'activity'; label: string }
  /** The lesson was written and saved. */
  | { lessonId: string; type: 'done' }
  /** Writing failed or was stopped; nothing was saved and the lesson is still planned. */
  | { lessonId: string; type: 'error'; message: string }

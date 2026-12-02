/**
 * Lesson data the lesson writer needs: specs (the planner's briefs) and resetting content
 * for a rewrite. Pure functions over a `Conn` (no Electron imports).
 */
import { and, asc, eq } from 'drizzle-orm'
import type { LessonProgress, LessonStatus, LessonWriteState } from '../../shared/data'
import type { LessonSpec } from '../../shared/plan'
import type { Conn } from './conn'
import { lessons } from './schema'

export interface OutlineLesson {
  id: string
  position: number
  title: string
  objective: string
  status: LessonStatus
  progress: LessonProgress
  spec: LessonSpec | null
}

function parseSpec(raw: string | null): LessonSpec | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as LessonSpec
  } catch {
    return null
  }
}

/** A goal's lessons in order, with their specs (no lesson content). */
export function listOutline(db: Conn, goalId: string): OutlineLesson[] {
  return db
    .select({
      id: lessons.id,
      position: lessons.position,
      title: lessons.title,
      objective: lessons.objective,
      status: lessons.status,
      progress: lessons.progress,
      spec: lessons.spec
    })
    .from(lessons)
    .where(eq(lessons.goalId, goalId))
    .orderBy(asc(lessons.position))
    .all()
    .map((l) => ({ ...l, spec: parseSpec(l.spec) }))
}

export function getLessonSpec(db: Conn, lessonId: string): LessonSpec | null {
  const row = db.select({ spec: lessons.spec }).from(lessons).where(eq(lessons.id, lessonId)).get()
  return parseSpec(row?.spec ?? null)
}

/**
 * Clears a written lesson's content so it can be written again. Progress and time spent
 * are kept. Returns false if the lesson doesn't exist or has no content.
 */
export function resetLessonContent(db: Conn, lessonId: string): boolean {
  return (
    db
      .update(lessons)
      .set({
        status: 'planned',
        contentMarkdown: null,
        generatedWith: null,
        generatedAt: null,
        writeState: 'idle',
        writeError: null,
        writeDraft: null
      })
      .where(and(eq(lessons.id, lessonId), eq(lessons.status, 'ready')))
      .run().changes > 0
  )
}

/** Records the lesson writer's state; a new run ('running') also clears the old draft. */
export function setWriteState(
  db: Conn,
  lessonId: string,
  state: LessonWriteState,
  error: string | null = null
): void {
  db.update(lessons)
    .set({
      writeState: state,
      writeError: error,
      ...(state === 'running' ? { writeDraft: null } : {})
    })
    .where(eq(lessons.id, lessonId))
    .run()
}

/** Saves the text streamed so far (empty clears it). Never touches the lesson content. */
export function saveWriteDraft(db: Conn, lessonId: string, text: string): void {
  db.update(lessons)
    .set({ writeDraft: text || null })
    .where(eq(lessons.id, lessonId))
    .run()
}

/** Saves a finished lesson: content, 'ready', write state 'done', draft cleared. */
export function saveWrittenLesson(
  db: Conn,
  lessonId: string,
  contentMarkdown: string,
  generatedWith: string
): void {
  db.update(lessons)
    .set({
      contentMarkdown,
      status: 'ready',
      generatedWith,
      generatedAt: Date.now(),
      writeState: 'done',
      writeError: null,
      writeDraft: null
    })
    .where(eq(lessons.id, lessonId))
    .run()
}

/** At startup: a write still marked 'running' was cut off when the app quit. */
export function markInterruptedWrites(db: Conn): number {
  return db
    .update(lessons)
    .set({ writeState: 'interrupted', writeError: null })
    .where(eq(lessons.writeState, 'running'))
    .run().changes
}

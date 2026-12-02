/**
 * Database access for lesson planning: the planning conversation, the concept map, the
 * draft plan, planner run state, and lesson feedback. Pure functions (no Electron imports).
 *
 * Functions that open a transaction take a `Db`; the rest take a `Conn` so they can also
 * run inside a caller's transaction.
 */
import { and, asc, eq, inArray, max, sql } from 'drizzle-orm'
import type { ConceptView, LessonSpec, PlanItem, PlanRunState, PlanStatus } from '../../shared/plan'
import type { Db } from './client'
import type { Conn } from './conn'
import {
  conceptPrereqs,
  concepts,
  goals,
  lessonFeedback,
  lessons,
  planMessages,
  PLAN_MESSAGE_KINDS,
  PLAN_RUN_STATES
} from './schema'

type PlanKind = (typeof PLAN_MESSAGE_KINDS)[number]

// ---------- goal + conversation ----------

/** Creates a goal from the learner's free-text request and opens its planning chat. */
export function createGoalFromPrompt(db: Db, prompt: string, intakeQuestion: string): string {
  return db.transaction((tx) => {
    const text = prompt.trim()
    const goal = tx
      .insert(goals)
      .values({ title: provisionalTitle(text), description: text, planStatus: 'planning' })
      .returning({ id: goals.id })
      .get()
    appendPlanItem(tx, goal.id, { role: 'user', kind: 'text', content: text })
    appendPlanItem(tx, goal.id, {
      role: 'assistant',
      kind: 'text',
      content: intakeQuestion
    })
    return goal.id
  })
}

/** A title until the planner names the goal: the first line, shortened. */
export function provisionalTitle(prompt: string): string {
  const first =
    prompt
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? 'New goal'
  return first.length > 60 ? `${first.slice(0, 57).trimEnd()}…` : first
}

export function setGoalTitle(db: Conn, goalId: string, title: string): void {
  db.update(goals)
    .set({ title: title.trim().slice(0, 120) })
    .where(eq(goals.id, goalId))
    .run()
}

export function setPlanStatus(db: Conn, goalId: string, status: PlanStatus): void {
  db.update(goals).set({ planStatus: status }).where(eq(goals.id, goalId)).run()
}

export function listPlanItems(db: Conn, goalId: string): PlanItem[] {
  return db
    .select()
    .from(planMessages)
    .where(eq(planMessages.goalId, goalId))
    .orderBy(asc(planMessages.seq))
    .all()
    .map(
      (m) =>
        ({
          id: m.id,
          role: m.role,
          kind: m.kind,
          content: m.content,
          data: m.data ? JSON.parse(m.data) : null,
          createdAt: m.createdAt
        }) as PlanItem
    )
}

export function appendPlanItem(
  db: Conn,
  goalId: string,
  item: { role: 'user' | 'assistant'; kind: PlanKind; content: string; data?: unknown }
): string {
  const row = db
    .select({ max: max(planMessages.seq) })
    .from(planMessages)
    .where(eq(planMessages.goalId, goalId))
    .get()
  return db
    .insert(planMessages)
    .values({
      goalId,
      seq: (row?.max ?? -1) + 1,
      role: item.role,
      kind: item.kind,
      content: item.content,
      data: item.data === undefined ? null : JSON.stringify(item.data)
    })
    .returning({ id: planMessages.id })
    .get().id
}

export function getPlanItem(db: Conn, goalId: string, itemId: string): PlanItem | null {
  return listPlanItems(db, goalId).find((i) => i.id === itemId) ?? null
}

export function setPlanItemData(db: Conn, itemId: string, data: unknown): void {
  db.update(planMessages)
    .set({ data: JSON.stringify(data) })
    .where(eq(planMessages.id, itemId))
    .run()
}

/** Updates a message's text (the planner's in-progress text is saved as it streams). */
export function setPlanItemContent(db: Conn, itemId: string, content: string): void {
  db.update(planMessages).set({ content }).where(eq(planMessages.id, itemId)).run()
}

export function deletePlanItem(db: Conn, itemId: string): void {
  db.delete(planMessages).where(eq(planMessages.id, itemId)).run()
}

// ---------- planner run state ----------

export function getPlanRun(
  db: Conn,
  goalId: string
): { state: PlanRunState; error: string | null } {
  const row = db
    .select({ state: goals.planRunState, error: goals.planRunError })
    .from(goals)
    .where(eq(goals.id, goalId))
    .get()
  return row ?? { state: 'idle', error: null }
}

export function setPlanRun(
  db: Conn,
  goalId: string,
  state: PlanRunState,
  error: string | null = null
): void {
  if (!PLAN_RUN_STATES.includes(state)) throw new Error(`Invalid run state: ${state}`)
  db.update(goals)
    .set({ planRunState: state, planRunError: error })
    .where(eq(goals.id, goalId))
    .run()
}

/** At startup: a run still marked 'running' was cut off when the app quit. */
export function markInterruptedRuns(db: Conn): number {
  return db
    .update(goals)
    .set({ planRunState: 'interrupted', planRunError: null })
    .where(eq(goals.planRunState, 'running'))
    .run().changes
}

// ---------- concept map ----------

export function getConceptMap(db: Conn, goalId: string): ConceptView[] {
  const rows = db
    .select()
    .from(concepts)
    .where(eq(concepts.goalId, goalId))
    .orderBy(asc(concepts.createdAt))
    .all()
  if (!rows.length) return []
  const edges = db
    .select()
    .from(conceptPrereqs)
    .where(
      inArray(
        conceptPrereqs.conceptId,
        rows.map((r) => r.id)
      )
    )
    .all()
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    why: r.why,
    isTarget: r.isTarget,
    known: r.known,
    prereqIds: edges.filter((e) => e.conceptId === r.id).map((e) => e.prereqId)
  }))
}

export interface AddedConcept {
  id: string
  title: string
  /** An existing concept with the same title was reused. */
  existing: boolean
}

/**
 * Adds concepts needed for `neededFor` (a concept id in this goal, or 'goal' for target
 * concepts). A concept whose title matches an existing one (case-insensitive) is reused,
 * so the map stays a graph rather than a tree of duplicates. Refuses edges that would
 * make a cycle.
 */
export function addConcepts(
  db: Db,
  goalId: string,
  neededFor: string,
  items: { title: string; why: string }[]
): AddedConcept[] {
  return db.transaction((tx) => {
    const t: Conn = tx
    const map = getConceptMap(t, goalId)
    let parentId: string | null = null
    if (neededFor !== 'goal') {
      const parent = map.find((c) => c.id === neededFor)
      if (!parent) throw new Error(`No concept with id ${neededFor} in this goal.`)
      parentId = parent.id
    }
    const out: AddedConcept[] = []
    for (const item of items) {
      const title = item.title.trim()
      if (!title) continue
      const match = map.find((c) => c.title.toLowerCase() === title.toLowerCase())
      let id: string
      if (match) {
        id = match.id
        if (!parentId && !match.isTarget) {
          t.update(concepts).set({ isTarget: true }).where(eq(concepts.id, id)).run()
        }
      } else {
        id = t
          .insert(concepts)
          .values({ goalId, title, why: item.why.trim(), isTarget: parentId === null })
          .returning({ id: concepts.id })
          .get().id
        map.push({
          id,
          title,
          why: item.why,
          isTarget: parentId === null,
          known: false,
          prereqIds: []
        })
      }
      if (parentId) {
        if (id === parentId || dependsOn(map, id, parentId)) {
          throw new Error(
            `"${title}" can't be a prerequisite of that concept: it already depends on it.`
          )
        }
        t.insert(conceptPrereqs)
          .values({ conceptId: parentId, prereqId: id })
          .onConflictDoNothing()
          .run()
        map.find((c) => c.id === parentId)!.prereqIds.push(id)
      }
      out.push({ id, title: match?.title ?? title, existing: !!match })
    }
    return out
  })
}

/** Does concept `from` (transitively) need concept `target`? */
function dependsOn(map: ConceptView[], from: string, target: string): boolean {
  const seen = new Set<string>()
  const stack = [from]
  while (stack.length) {
    const id = stack.pop()!
    if (id === target) return true
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...(map.find((c) => c.id === id)?.prereqIds ?? []))
  }
  return false
}

export function setConceptsKnown(db: Conn, goalId: string, ids: string[], known: boolean): number {
  if (!ids.length) return 0
  return db
    .update(concepts)
    .set({ known })
    .where(and(eq(concepts.goalId, goalId), inArray(concepts.id, ids)))
    .run().changes
}

export function removeConcept(db: Conn, goalId: string, id: string): boolean {
  return (
    db
      .delete(concepts)
      .where(and(eq(concepts.goalId, goalId), eq(concepts.id, id)))
      .run().changes > 0
  )
}

// ---------- draft plan ----------

export function getPlanDraft(db: Conn, goalId: string): LessonSpec[] | null {
  const row = db.select({ draft: goals.planDraft }).from(goals).where(eq(goals.id, goalId)).get()
  return row?.draft ? (JSON.parse(row.draft) as LessonSpec[]) : null
}

export function setPlanDraft(db: Conn, goalId: string, draft: LessonSpec[]): void {
  db.update(goals)
    .set({ planDraft: JSON.stringify(draft) })
    .where(eq(goals.id, goalId))
    .run()
}

/**
 * Turns the draft plan into lessons. Lessons the learner has already started or that
 * have content are kept; untouched planned lessons are replaced by the new plan, which
 * is appended after the kept ones. Returns the number of lessons created.
 */
export function acceptPlan(db: Db, goalId: string): number {
  return db.transaction((tx) => {
    const t: Conn = tx
    const draft = getPlanDraft(t, goalId)
    if (!draft?.length) throw new Error('There is no proposed plan to accept.')
    t.delete(lessons)
      .where(
        and(
          eq(lessons.goalId, goalId),
          eq(lessons.status, 'planned'),
          eq(lessons.progress, 'not_started')
        )
      )
      .run()
    // Re-number the kept lessons 0..n-1, then append the plan.
    const kept = t
      .select({ id: lessons.id })
      .from(lessons)
      .where(eq(lessons.goalId, goalId))
      .orderBy(asc(lessons.position))
      .all()
    kept.forEach((l, i) => t.update(lessons).set({ position: i }).where(eq(lessons.id, l.id)).run())
    draft.forEach((spec, i) => {
      t.insert(lessons)
        .values({
          goalId,
          position: kept.length + i,
          title: spec.title,
          objective: spec.objectives[0] ?? spec.goal,
          status: 'planned',
          spec: JSON.stringify(spec)
        })
        .run()
    })
    t.update(goals)
      .set({ planStatus: 'accepted', planDraft: null, updatedAt: Date.now() })
      .where(eq(goals.id, goalId))
      .run()
    return draft.length
  })
}

// ---------- lesson feedback ----------

export function addLessonFeedback(db: Conn, lessonId: string, content: string): string {
  return db
    .insert(lessonFeedback)
    .values({ lessonId, content: content.trim() })
    .returning({ id: lessonFeedback.id })
    .get().id
}

/** All feedback left on a goal's lessons, oldest first, for the next lesson writer. */
export function listGoalFeedback(
  db: Conn,
  goalId: string
): { lessonTitle: string; content: string; createdAt: number }[] {
  return db
    .select({
      lessonTitle: lessons.title,
      content: lessonFeedback.content,
      createdAt: lessonFeedback.createdAt
    })
    .from(lessonFeedback)
    .innerJoin(lessons, eq(lessons.id, lessonFeedback.lessonId))
    .where(eq(lessons.goalId, goalId))
    .orderBy(asc(lessonFeedback.createdAt), sql`"lesson_feedback"."rowid"`)
    .all()
}

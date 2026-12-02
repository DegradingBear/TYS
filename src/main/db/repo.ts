/**
 * All database reads and writes. Pure functions over a `Db`, with no Electron imports,
 * so they can be tested against an in-memory database.
 */
import { and, asc, count, desc, eq, getTableColumns, gt, gte, lt, lte, max, sql } from 'drizzle-orm'
import type {
  ChatSummary,
  GoalDetail,
  GoalSummary,
  GoalUpdate,
  LessonDetail,
  LessonProgress,
  LessonSummary,
  MaterialView,
  NewGoalInput,
  NewLessonInput,
  StoredMessage
} from '../../shared/data'
import type { Db } from './client'
import {
  chatMessages,
  chats,
  goalMaterials,
  goals,
  learnerProfile,
  lessons,
  type Chat
} from './schema'

const PREVIEW_CHARS = 280

/** The database or an open transaction on it. */
type Conn = Db | Parameters<Parameters<Db['transaction']>[0]>[0]

// ---------- goals ----------

const goalSummaryColumns = {
  ...getTableColumns(goals),
  lessonCount: sql<number>`count(${lessons.id})`,
  completedLessonCount: sql<number>`coalesce(sum(case when ${lessons.progress} = 'completed' then 1 else 0 end), 0)`,
  lastOpenedAt: sql<number | null>`max(${lessons.lastOpenedAt})`
}

export function listGoals(db: Db): GoalSummary[] {
  return db
    .select(goalSummaryColumns)
    .from(goals)
    .leftJoin(lessons, eq(lessons.goalId, goals.id))
    .groupBy(goals.id)
    .orderBy(desc(sql`coalesce(max(${lessons.lastOpenedAt}), ${goals.updatedAt})`))
    .all()
}

export function getGoal(db: Db, goalId: string): GoalDetail | null {
  const summary = db
    .select(goalSummaryColumns)
    .from(goals)
    .leftJoin(lessons, eq(lessons.goalId, goals.id))
    .where(eq(goals.id, goalId))
    .groupBy(goals.id)
    .get()
  if (!summary) return null
  return {
    ...summary,
    materials: listMaterials(db, goalId),
    lessons: listLessons(db, goalId)
  }
}

export function createGoal(db: Db, input: NewGoalInput): string {
  return db.transaction((tx) => {
    const goal = tx
      .insert(goals)
      .values({ title: input.title.trim(), description: input.description.trim() })
      .returning({ id: goals.id })
      .get()
    if (input.notes?.trim()) {
      addTextMaterial(tx, goal.id, 'Notes', input.notes.trim())
    }
    return goal.id
  })
}

export function updateGoal(db: Db, goalId: string, update: GoalUpdate): void {
  const values: Partial<typeof goals.$inferInsert> = {}
  if (update.title !== undefined) values.title = update.title.trim()
  if (update.description !== undefined) values.description = update.description.trim()
  if (update.status !== undefined) values.status = update.status
  if (Object.keys(values).length) db.update(goals).set(values).where(eq(goals.id, goalId)).run()
}

/** Deletes a goal with its materials, lessons and chats. Returns the material files to remove from disk. */
export function deleteGoal(db: Db, goalId: string): string[] {
  return db.transaction((tx) => {
    const files = tx
      .select({ filePath: goalMaterials.filePath })
      .from(goalMaterials)
      .where(eq(goalMaterials.goalId, goalId))
      .all()
      .flatMap((m) => (m.filePath ? [m.filePath] : []))
    tx.delete(goals).where(eq(goals.id, goalId)).run()
    return files
  })
}

// ---------- materials ----------

function listMaterials(db: Db, goalId: string): MaterialView[] {
  return db
    .select()
    .from(goalMaterials)
    .where(eq(goalMaterials.goalId, goalId))
    .orderBy(asc(goalMaterials.position))
    .all()
    .map((m) => ({
      id: m.id,
      kind: m.kind,
      name: m.name,
      description: m.description,
      preview: m.textContent ? m.textContent.slice(0, PREVIEW_CHARS) : null,
      hasText: m.textContent !== null && m.textContent.trim() !== '',
      mimeType: m.mimeType,
      sizeBytes: m.sizeBytes,
      pageCount: m.pageCount,
      createdAt: m.createdAt
    }))
}

function nextMaterialPosition(db: Conn, goalId: string): number {
  const row = db
    .select({ max: max(goalMaterials.position) })
    .from(goalMaterials)
    .where(eq(goalMaterials.goalId, goalId))
    .get()
  return (row?.max ?? -1) + 1
}

export function addTextMaterial(
  db: Conn,
  goalId: string,
  name: string,
  text: string,
  description = ''
): string {
  return db
    .insert(goalMaterials)
    .values({
      goalId,
      kind: 'text',
      name,
      description: description.trim(),
      textContent: text,
      position: nextMaterialPosition(db, goalId)
    })
    .returning({ id: goalMaterials.id })
    .get().id
}

export function addFileMaterial(
  db: Db,
  goalId: string,
  file: {
    name: string
    filePath: string
    mimeType: string | null
    sizeBytes: number
    text: string | null
    pageCount?: number | null
    description?: string
  }
): string {
  return db
    .insert(goalMaterials)
    .values({
      goalId,
      kind: 'file',
      name: file.name,
      description: file.description?.trim() ?? '',
      filePath: file.filePath,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      pageCount: file.pageCount ?? null,
      textContent: file.text,
      position: nextMaterialPosition(db, goalId)
    })
    .returning({ id: goalMaterials.id })
    .get().id
}

/** Renames a material or changes its description. */
export function updateMaterial(
  db: Db,
  materialId: string,
  update: { name?: string; description?: string }
): void {
  const values: Partial<typeof goalMaterials.$inferInsert> = {}
  if (update.name !== undefined) values.name = update.name.trim()
  if (update.description !== undefined) values.description = update.description.trim()
  if (Object.keys(values).length) {
    db.update(goalMaterials).set(values).where(eq(goalMaterials.id, materialId)).run()
  }
}

/** Removes a material. Returns its file path (relative to the materials folder), if any. */
export function removeMaterial(db: Db, materialId: string): string | null {
  const row = db
    .delete(goalMaterials)
    .where(eq(goalMaterials.id, materialId))
    .returning({ filePath: goalMaterials.filePath })
    .get()
  return row?.filePath ?? null
}

/** Full text of every material in a goal, for AI context. */
export function getMaterialTexts(db: Db, goalId: string): { name: string; text: string }[] {
  return db
    .select({ name: goalMaterials.name, text: goalMaterials.textContent })
    .from(goalMaterials)
    .where(eq(goalMaterials.goalId, goalId))
    .orderBy(asc(goalMaterials.position))
    .all()
    .flatMap((m) => (m.text ? [{ name: m.name, text: m.text }] : []))
}

// ---------- lessons ----------

const lessonSummaryColumns = {
  id: lessons.id,
  goalId: lessons.goalId,
  position: lessons.position,
  title: lessons.title,
  objective: lessons.objective,
  status: lessons.status,
  progress: lessons.progress,
  lastOpenedAt: lessons.lastOpenedAt,
  timeSpentSeconds: lessons.timeSpentSeconds,
  completedAt: lessons.completedAt
}

export function listLessons(db: Db, goalId: string): LessonSummary[] {
  return db
    .select(lessonSummaryColumns)
    .from(lessons)
    .where(eq(lessons.goalId, goalId))
    .orderBy(asc(lessons.position))
    .all()
}

export function getLesson(db: Db, lessonId: string): LessonDetail | null {
  return (
    db
      .select({
        ...lessonSummaryColumns,
        goalTitle: goals.title,
        contentMarkdown: lessons.contentMarkdown,
        generatedWith: lessons.generatedWith
      })
      .from(lessons)
      .innerJoin(goals, eq(goals.id, lessons.goalId))
      .where(eq(lessons.id, lessonId))
      .get() ?? null
  )
}

/** Adds a lesson at `input.position` (default: the end), shifting later lessons down. */
export function createLesson(db: Db, goalId: string, input: NewLessonInput): string {
  return db.transaction((tx) => {
    const { n } = tx.select({ n: count() }).from(lessons).where(eq(lessons.goalId, goalId)).get()!
    const position = Math.max(0, Math.min(input.position ?? n, n))
    tx.update(lessons)
      .set({ position: sql`${lessons.position} + 1` })
      .where(and(eq(lessons.goalId, goalId), gte(lessons.position, position)))
      .run()
    const content = input.contentMarkdown ?? null
    return tx
      .insert(lessons)
      .values({
        goalId,
        position,
        title: input.title.trim(),
        objective: input.objective?.trim() ?? '',
        contentMarkdown: content,
        status: content !== null ? 'ready' : 'planned',
        generatedWith: input.generatedWith ?? null,
        generatedAt: content !== null ? Date.now() : null
      })
      .returning({ id: lessons.id })
      .get().id
  })
}

/** Writes a lesson's content and marks it ready. */
export function setLessonContent(
  db: Db,
  lessonId: string,
  contentMarkdown: string,
  generatedWith: string | null
): void {
  db.update(lessons)
    .set({ contentMarkdown, status: 'ready', generatedWith, generatedAt: Date.now() })
    .where(eq(lessons.id, lessonId))
    .run()
}

/** Moves a lesson to `newPosition` within its goal, keeping positions contiguous. */
export function moveLesson(db: Db, lessonId: string, newPosition: number): void {
  db.transaction((tx) => {
    const lesson = tx
      .select({ goalId: lessons.goalId, position: lessons.position })
      .from(lessons)
      .where(eq(lessons.id, lessonId))
      .get()
    if (!lesson) return
    const { n } = tx
      .select({ n: count() })
      .from(lessons)
      .where(eq(lessons.goalId, lesson.goalId))
      .get()!
    const to = Math.max(0, Math.min(newPosition, n - 1))
    const from = lesson.position
    if (to === from) return
    const inGoal = eq(lessons.goalId, lesson.goalId)
    if (to < from) {
      tx.update(lessons)
        .set({ position: sql`${lessons.position} + 1` })
        .where(and(inGoal, gte(lessons.position, to), lt(lessons.position, from)))
        .run()
    } else {
      tx.update(lessons)
        .set({ position: sql`${lessons.position} - 1` })
        .where(and(inGoal, gt(lessons.position, from), lte(lessons.position, to)))
        .run()
    }
    tx.update(lessons).set({ position: to }).where(eq(lessons.id, lessonId)).run()
  })
}

export function deleteLesson(db: Db, lessonId: string): void {
  db.transaction((tx) => {
    const lesson = tx
      .delete(lessons)
      .where(eq(lessons.id, lessonId))
      .returning({ goalId: lessons.goalId, position: lessons.position })
      .get()
    if (!lesson) return
    tx.update(lessons)
      .set({ position: sql`${lessons.position} - 1` })
      .where(and(eq(lessons.goalId, lesson.goalId), gt(lessons.position, lesson.position)))
      .run()
  })
}

/** Records that the lesson was opened; a not-started lesson becomes in progress. */
export function markLessonOpened(db: Db, lessonId: string): void {
  db.update(lessons)
    .set({
      lastOpenedAt: Date.now(),
      progress: sql`case when ${lessons.progress} = 'not_started' then 'in_progress' else ${lessons.progress} end`
    })
    .where(eq(lessons.id, lessonId))
    .run()
}

export function addLessonTime(db: Db, lessonId: string, seconds: number): void {
  const s = Math.max(0, Math.min(Math.round(seconds), 3600))
  if (!s) return
  db.update(lessons)
    .set({ timeSpentSeconds: sql`${lessons.timeSpentSeconds} + ${s}` })
    .where(eq(lessons.id, lessonId))
    .run()
}

export function setLessonProgress(db: Db, lessonId: string, progress: LessonProgress): void {
  db.update(lessons)
    .set({ progress, completedAt: progress === 'completed' ? Date.now() : null })
    .where(eq(lessons.id, lessonId))
    .run()
}

// ---------- chats ----------

export function listChats(db: Db, lessonId: string): ChatSummary[] {
  return db
    .select({
      id: chats.id,
      title: chats.title,
      createdAt: chats.createdAt,
      updatedAt: chats.updatedAt,
      messageCount: count(chatMessages.id)
    })
    .from(chats)
    .leftJoin(chatMessages, eq(chatMessages.chatId, chats.id))
    .where(eq(chats.lessonId, lessonId))
    .groupBy(chats.id)
    .orderBy(desc(chats.updatedAt))
    .all()
}

export function getChat(db: Db, chatId: string): Chat | null {
  return db.select().from(chats).where(eq(chats.id, chatId)).get() ?? null
}

export function createChat(db: Db, lessonId: string, title: string): string {
  return db
    .insert(chats)
    .values({ lessonId, title: title.trim().slice(0, 80) })
    .returning({ id: chats.id })
    .get().id
}

export function deleteChat(db: Db, chatId: string): void {
  db.delete(chats).where(eq(chats.id, chatId)).run()
}

export function getChatMessages(db: Db, chatId: string): StoredMessage[] {
  return db
    .select({
      id: chatMessages.id,
      role: chatMessages.role,
      content: chatMessages.content,
      provider: chatMessages.provider,
      model: chatMessages.model,
      createdAt: chatMessages.createdAt
    })
    .from(chatMessages)
    .where(eq(chatMessages.chatId, chatId))
    .orderBy(asc(chatMessages.seq))
    .all()
}

export function appendMessage(
  db: Db,
  chatId: string,
  msg: { role: 'user' | 'assistant'; content: string; provider?: string; model?: string }
): string {
  return db.transaction((tx) => {
    const row = tx
      .select({ max: max(chatMessages.seq) })
      .from(chatMessages)
      .where(eq(chatMessages.chatId, chatId))
      .get()
    const id = tx
      .insert(chatMessages)
      .values({
        chatId,
        seq: (row?.max ?? -1) + 1,
        role: msg.role,
        content: msg.content,
        provider: msg.provider ?? null,
        model: msg.model ?? null
      })
      .returning({ id: chatMessages.id })
      .get().id
    tx.update(chats).set({ updatedAt: Date.now() }).where(eq(chats.id, chatId)).run()
    return id
  })
}

/** Remembers (or clears) the Claude Code session for a chat and how many messages it has seen. */
export function setChatClaudeSession(
  db: Db,
  chatId: string,
  sessionId: string | null,
  messagesSeen: number
): void {
  db.update(chats)
    .set({ claudeSessionId: sessionId, claudeSessionMessages: sessionId ? messagesSeen : 0 })
    .where(eq(chats.id, chatId))
    .run()
}

// ---------- learner profile ----------

export function getLearnerProfile(db: Db): string {
  return (
    db
      .select({ content: learnerProfile.contentMarkdown })
      .from(learnerProfile)
      .where(eq(learnerProfile.id, 1))
      .get()?.content ?? ''
  )
}

export function setLearnerProfile(db: Db, contentMarkdown: string): void {
  db.insert(learnerProfile)
    .values({ id: 1, contentMarkdown })
    .onConflictDoUpdate({
      target: learnerProfile.id,
      set: { contentMarkdown, updatedAt: Date.now() }
    })
    .run()
}

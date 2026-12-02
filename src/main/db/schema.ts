/**
 * Database schema: the single source of truth for the SQLite layout.
 *
 * Never edit the database by hand and never edit an existing migration. To change the
 * schema: edit this file, run `npm run db:generate`, review the new SQL file in
 * `drizzle/`, and commit both. The app applies pending migrations on startup, so every
 * install (and every fresh clone) ends up with the same database.
 *
 * Conventions:
 *  - ids are UUID strings (generated in app code)
 *  - timestamps are Unix epoch milliseconds (INTEGER)
 *  - enums are TEXT with a CHECK constraint
 *  - child rows are deleted with their parent (ON DELETE CASCADE)
 */
/* eslint-disable @typescript-eslint/explicit-function-return-type -- Drizzle column builders carry inferred types */
import { sql } from 'drizzle-orm'
import { check, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID())
const createdAt = () =>
  integer('created_at')
    .notNull()
    .$defaultFn(() => Date.now())
const updatedAt = () =>
  integer('updated_at')
    .notNull()
    .$defaultFn(() => Date.now())
    .$onUpdateFn(() => Date.now())

export const GOAL_STATUSES = ['active', 'completed', 'archived'] as const
export const MATERIAL_KINDS = ['text', 'file'] as const
export const LESSON_STATUSES = ['planned', 'ready'] as const
export const LESSON_PROGRESS = ['not_started', 'in_progress', 'completed'] as const
export const MESSAGE_ROLES = ['user', 'assistant'] as const
export const PLAN_STATUSES = ['none', 'planning', 'accepted'] as const
export const PLAN_MESSAGE_KINDS = ['text', 'activity', 'spectrum', 'choice', 'plan'] as const
export const PLAN_RUN_STATES = ['idle', 'running', 'done', 'error', 'interrupted'] as const

const inList = (column: string, values: readonly string[]) =>
  sql.raw(`${column} IN (${values.map((v) => `'${v}'`).join(', ')})`)

/**
 * A learning goal, e.g. "Understand how vaccines train the immune system" or
 * "Be able to answer A-level mechanics questions like these". Groups an ordered set of lessons.
 */
export const goals = sqliteTable(
  'goals',
  {
    id: id(),
    title: text('title').notNull(),
    /** The goal in the learner's own words. */
    description: text('description').notNull().default(''),
    status: text('status', { enum: GOAL_STATUSES }).notNull().default('active'),
    /**
     * Lesson planning: 'none' (no planning chat), 'planning' (chat in progress) or
     * 'accepted' (a plan was accepted into lessons). Checked in code: SQLite can't add a
     * CHECK constraint to an existing table without rebuilding it.
     */
    planStatus: text('plan_status', { enum: PLAN_STATUSES }).notNull().default('none'),
    /** The planner's latest proposed plan (JSON array of LessonSpec), until accepted. */
    planDraft: text('plan_draft'),
    /**
     * Outcome of the latest planner run, so the UI can offer Resume after an error, a
     * stop, or the app quitting mid-run ('running' left over at startup = interrupted).
     * Checked in code, like plan_status.
     */
    planRunState: text('plan_run_state', { enum: PLAN_RUN_STATES }).notNull().default('idle'),
    /** Error message of the latest run, when it failed. */
    planRunError: text('plan_run_error'),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (t) => [
    check('goals_status_check', inList('status', GOAL_STATUSES)),
    index('goals_status_idx').on(t.status)
  ]
)

/**
 * Source material attached to a goal: pasted text (e.g. example exam questions, notes) or
 * a file. Files live in the app data folder under `materials/`; `filePath` is relative to it.
 */
export const goalMaterials = sqliteTable(
  'goal_materials',
  {
    id: id(),
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: MATERIAL_KINDS }).notNull(),
    /** Display name: the file name, or a short label for pasted text. */
    name: text('name').notNull(),
    /** What the material is, in the learner's words, e.g. "Past paper 2023", "Mark scheme". */
    description: text('description').notNull().default(''),
    /** The pasted text, or text extracted from the file (null until extracted). */
    textContent: text('text_content'),
    filePath: text('file_path'),
    mimeType: text('mime_type'),
    sizeBytes: integer('size_bytes'),
    /** PDFs: number of pages. In `textContent`, pages are separated by form feeds ("\f"). */
    pageCount: integer('page_count'),
    position: integer('position').notNull(),
    createdAt: createdAt()
  },
  (t) => [
    check('goal_materials_kind_check', inList('kind', MATERIAL_KINDS)),
    check(
      'goal_materials_content_check',
      sql`(kind = 'text' AND text_content IS NOT NULL) OR (kind = 'file' AND file_path IS NOT NULL)`
    ),
    index('goal_materials_goal_idx').on(t.goalId, t.position)
  ]
)

/** One lesson in a goal. `position` orders lessons within their goal (0-based, contiguous). */
export const lessons = sqliteTable(
  'lessons',
  {
    id: id(),
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    title: text('title').notNull(),
    /** What the learner should be able to do after this lesson. */
    objective: text('objective').notNull().default(''),
    /** planned: outlined, no content yet. ready: content is written. */
    status: text('status', { enum: LESSON_STATUSES }).notNull().default('planned'),
    /** Lesson body (markdown with LaTeX and tutor tags). Null while planned. */
    contentMarkdown: text('content_markdown'),
    /** Which model/provider wrote the content, e.g. "claude-opus-5-5 (api)". */
    generatedWith: text('generated_with'),
    generatedAt: integer('generated_at'),
    /** The planner's brief for this lesson (JSON LessonSpec): goal, prerequisites, topics… */
    spec: text('spec'),
    /**
     * Outcome of the latest lesson-writer run, like goals.plan_run_state: 'running' left
     * over at startup = interrupted. Checked in code.
     */
    writeState: text('write_state', { enum: PLAN_RUN_STATES }).notNull().default('idle'),
    /** Error message of the latest write, when it failed. */
    writeError: text('write_error'),
    /**
     * The lesson text streamed so far, saved every few seconds while writing so a reopened
     * page (or one after a restart) can show it. Never shown as the lesson; cleared on success.
     */
    writeDraft: text('write_draft'),
    // progress
    progress: text('progress', { enum: LESSON_PROGRESS }).notNull().default('not_started'),
    lastOpenedAt: integer('last_opened_at'),
    timeSpentSeconds: integer('time_spent_seconds').notNull().default(0),
    completedAt: integer('completed_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (t) => [
    check('lessons_status_check', inList('status', LESSON_STATUSES)),
    check('lessons_progress_check', inList('progress', LESSON_PROGRESS)),
    check(
      'lessons_ready_has_content_check',
      sql`status <> 'ready' OR content_markdown IS NOT NULL`
    ),
    index('lessons_goal_position_idx').on(t.goalId, t.position)
  ]
)

/** A tutor conversation about one lesson. A lesson can have many. */
export const chats = sqliteTable(
  'chats',
  {
    id: id(),
    lessonId: text('lesson_id')
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    /** Short label, from the first user message. */
    title: text('title').notNull().default(''),
    /**
     * Claude Code provider only: the session holding this conversation, and how many
     * messages it has seen. Resumed only while it has seen every message.
     */
    claudeSessionId: text('claude_session_id'),
    claudeSessionMessages: integer('claude_session_messages').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (t) => [index('chats_lesson_idx').on(t.lessonId, t.updatedAt)]
)

export const chatMessages = sqliteTable(
  'chat_messages',
  {
    id: id(),
    chatId: text('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    /** Order within the chat (0-based). */
    seq: integer('seq').notNull(),
    role: text('role', { enum: MESSAGE_ROLES }).notNull(),
    content: text('content').notNull(),
    /** Assistant messages: which provider/model replied. */
    provider: text('provider'),
    model: text('model'),
    createdAt: createdAt()
  },
  (t) => [
    check('chat_messages_role_check', inList('role', MESSAGE_ROLES)),
    index('chat_messages_chat_seq_idx').on(t.chatId, t.seq)
  ]
)

/**
 * App-wide "about the learner" document (background, level, preferences) that the AI can
 * consult for any goal. Single row: id is always 1.
 */
export const learnerProfile = sqliteTable(
  'learner_profile',
  {
    id: integer('id').primaryKey(),
    contentMarkdown: text('content_markdown').notNull().default(''),
    updatedAt: updatedAt()
  },
  () => [check('learner_profile_singleton_check', sql`id = 1`)]
)

/**
 * The lesson-planning conversation for a goal. Besides text, the planner posts activity
 * lines ("Searching: …"), clickable widgets (spectrum, choice) and plan proposals;
 * `data` holds their JSON payload.
 */
export const planMessages = sqliteTable(
  'plan_messages',
  {
    id: id(),
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    role: text('role', { enum: MESSAGE_ROLES }).notNull(),
    kind: text('kind', { enum: PLAN_MESSAGE_KINDS }).notNull().default('text'),
    content: text('content').notNull().default(''),
    data: text('data'),
    createdAt: createdAt()
  },
  (t) => [
    check('plan_messages_role_check', inList('role', MESSAGE_ROLES)),
    check('plan_messages_kind_check', inList('kind', PLAN_MESSAGE_KINDS)),
    index('plan_messages_goal_seq_idx').on(t.goalId, t.seq)
  ]
)

/**
 * A concept or skill in a goal's concept map, built by the planner working backwards
 * from the goal. `isTarget`: needed directly for the goal. `known`: the learner already
 * understands it, so it isn't taught.
 */
export const concepts = sqliteTable(
  'concepts',
  {
    id: id(),
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** Why it's needed (for its dependants, or for the goal). */
    why: text('why').notNull().default(''),
    isTarget: integer('is_target', { mode: 'boolean' }).notNull().default(false),
    known: integer('known', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt()
  },
  (t) => [index('concepts_goal_idx').on(t.goalId)]
)

/** "conceptId needs prereqId": an edge in the concept map. */
export const conceptPrereqs = sqliteTable(
  'concept_prereqs',
  {
    conceptId: text('concept_id')
      .notNull()
      .references(() => concepts.id, { onDelete: 'cascade' }),
    prereqId: text('prereq_id')
      .notNull()
      .references(() => concepts.id, { onDelete: 'cascade' })
  },
  (t) => [
    primaryKey({ columns: [t.conceptId, t.prereqId] }),
    check('concept_prereqs_no_self_check', sql`concept_id <> prereq_id`),
    index('concept_prereqs_prereq_idx').on(t.prereqId)
  ]
)

/** Optional feedback a learner leaves when finishing a lesson; given to later lesson writers. */
export const lessonFeedback = sqliteTable(
  'lesson_feedback',
  {
    id: id(),
    lessonId: text('lesson_id')
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    createdAt: createdAt()
  },
  (t) => [index('lesson_feedback_lesson_idx').on(t.lessonId)]
)

export type Goal = typeof goals.$inferSelect
export type GoalMaterial = typeof goalMaterials.$inferSelect
export type Lesson = typeof lessons.$inferSelect
export type Chat = typeof chats.$inferSelect
export type ChatMessage = typeof chatMessages.$inferSelect
export type PlanMessage = typeof planMessages.$inferSelect
export type Concept = typeof concepts.$inferSelect

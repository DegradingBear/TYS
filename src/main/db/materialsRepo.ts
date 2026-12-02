/**
 * Database access for goal materials. Listing and counting never load `text_content`
 * (it can be millions of characters per material); only reading one material does.
 */
import { and, asc, count, eq, max, sql } from 'drizzle-orm'
import type { MaterialView } from '../../shared/data'
import type { Conn } from './conn'
import { goalMaterials } from './schema'

export const PREVIEW_CHARS = 280

/** SQL: the material has text the AI can read (blank text is never stored; see `cleanText`). */
export const hasTextSql = sql<number>`(${goalMaterials.textContent} is not null)`

/** Stored text, or null for empty/whitespace-only text. */
function cleanText(text: string | null | undefined): string | null {
  return text && text.trim() ? text : null
}

/** Materials of a goal for display: metadata plus a short text preview, no full text. */
export function listMaterials(db: Conn, goalId: string): MaterialView[] {
  return db
    .select({
      id: goalMaterials.id,
      kind: goalMaterials.kind,
      name: goalMaterials.name,
      description: goalMaterials.description,
      preview: sql<string | null>`substr(${goalMaterials.textContent}, 1, ${PREVIEW_CHARS})`,
      hasText: hasTextSql,
      mimeType: goalMaterials.mimeType,
      sizeBytes: goalMaterials.sizeBytes,
      pageCount: goalMaterials.pageCount,
      createdAt: goalMaterials.createdAt
    })
    .from(goalMaterials)
    .where(eq(goalMaterials.goalId, goalId))
    .orderBy(asc(goalMaterials.position))
    .all()
    .map((m) => ({ ...m, hasText: !!m.hasText }))
}

/** Number of materials attached to a goal (for prompts that only mention how many exist). */
export function countMaterials(db: Conn, goalId: string): number {
  return (
    db.select({ n: count() }).from(goalMaterials).where(eq(goalMaterials.goalId, goalId)).get()
      ?.n ?? 0
  )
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
  if (!text.trim()) throw new Error('A text material needs some text.')
  return db
    .insert(goalMaterials)
    .values({
      goalId,
      kind: 'text',
      name: name.trim(),
      description: description.trim(),
      textContent: text,
      position: nextMaterialPosition(db, goalId)
    })
    .returning({ id: goalMaterials.id })
    .get().id
}

export interface NewFileMaterial {
  name: string
  /** Stored file name inside the materials folder. */
  filePath: string
  mimeType: string | null
  sizeBytes: number
  /** Extracted text (pages separated by PAGE_BREAK), or null if none. */
  text: string | null
  pageCount?: number | null
  description?: string
}

export function addFileMaterial(db: Conn, goalId: string, file: NewFileMaterial): string {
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
      textContent: cleanText(file.text),
      position: nextMaterialPosition(db, goalId)
    })
    .returning({ id: goalMaterials.id })
    .get().id
}

/** Renames a material or changes its description. Returns whether it exists. */
export function updateMaterial(
  db: Conn,
  materialId: string,
  update: { name?: string; description?: string }
): boolean {
  const values: Partial<typeof goalMaterials.$inferInsert> = {}
  if (update.name !== undefined) values.name = update.name.trim()
  if (update.description !== undefined) values.description = update.description.trim()
  if (!Object.keys(values).length) return true
  return (
    db.update(goalMaterials).set(values).where(eq(goalMaterials.id, materialId)).run().changes > 0
  )
}

/** Removes a material. Returns its file path (relative to the materials folder), if any. */
export function removeMaterial(db: Conn, materialId: string): string | null {
  const row = db
    .delete(goalMaterials)
    .where(eq(goalMaterials.id, materialId))
    .returning({ filePath: goalMaterials.filePath })
    .get()
  return row?.filePath ?? null
}

/** Stored file names of a goal's materials (to delete from disk with the goal). */
export function materialFilePaths(db: Conn, goalId: string): string[] {
  return db
    .select({ filePath: goalMaterials.filePath })
    .from(goalMaterials)
    .where(and(eq(goalMaterials.goalId, goalId), sql`${goalMaterials.filePath} is not null`))
    .all()
    .map((m) => m.filePath!)
}

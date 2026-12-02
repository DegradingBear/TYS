import { copyFileSync, readFileSync, statSync } from 'fs'
import { basename, extname, join } from 'path'
import type { AttachedFile } from '../../shared/data'
import type { Db } from '../db/client'
import * as repo from '../db/repo'
import { extractPdfText } from './pdf'

export const MAX_FILE_BYTES = 50 * 1024 * 1024
/** Cap on stored text per material. */
const MAX_TEXT_CHARS = 2_000_000

export const MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.csv': 'text/csv',
  '.tex': 'application/x-tex',
  '.json': 'application/json'
}
const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.csv', '.tex', '.json'])

/**
 * Copies files into `materialsDir` under generated names and records them on the goal.
 * Text files are read as-is; PDFs have their text extracted page by page. A file whose
 * text can't be extracted is still attached (with no text). Files over the size limit
 * are skipped.
 */
export async function attachFiles(
  db: Db,
  goalId: string,
  paths: string[],
  materialsDir: string
): Promise<AttachedFile[]> {
  const attached: AttachedFile[] = []
  for (const src of paths) {
    const size = statSync(src).size
    if (size > MAX_FILE_BYTES) continue
    const ext = extname(src).toLowerCase()

    let text: string | null = null
    let pageCount: number | null = null
    if (TEXT_EXTENSIONS.has(ext)) {
      text = readFileSync(src, 'utf8')
    } else if (ext === '.pdf') {
      const pdf = await extractPdfText(readFileSync(src))
      if (pdf) {
        text = pdf.text.trim() ? pdf.text : null
        pageCount = pdf.pageCount
      }
    }
    if (text) text = text.slice(0, MAX_TEXT_CHARS)

    const stored = `${crypto.randomUUID()}${ext}`
    copyFileSync(src, join(materialsDir, stored))
    const id = repo.addFileMaterial(db, goalId, {
      name: basename(src),
      filePath: stored,
      mimeType: MIME[ext] ?? null,
      sizeBytes: size,
      text,
      pageCount
    })
    attached.push({ id, name: basename(src), pageCount, hasText: !!text })
  }
  return attached
}

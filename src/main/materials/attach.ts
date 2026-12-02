import { copyFile, readFile, rm, stat } from 'fs/promises'
import { basename, extname, join } from 'path'
import type { AttachResult, SkippedFile } from '../../shared/data'
import type { Conn } from '../db/conn'
import { addFileMaterial } from '../db/materialsRepo'
import { clipToPages, type PdfExtractor } from './pdf'
import { extractPdfInWorker } from './pdfInWorker'

export const MAX_FILE_BYTES = 50 * 1024 * 1024
/** Cap on stored text per material, pasted or extracted. */
export const MAX_MATERIAL_TEXT_CHARS = 2_000_000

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

export interface AttachOptions {
  /** How to extract PDF text. Defaults to a worker thread; tests pass an in-process one. */
  extractPdf?: PdfExtractor
}

/**
 * Copies files into `materialsDir` under generated names and records them on the goal.
 * Text files are read as-is; PDFs have their text extracted page by page (off the main
 * thread). A file whose text can't be extracted is still attached, without text.
 *
 * Each file is attached independently: a file that is too large, unreadable, or fails to
 * save is reported in `skipped` (and leaves nothing behind) instead of failing the rest.
 */
export async function attachFiles(
  db: Conn,
  goalId: string,
  paths: string[],
  materialsDir: string,
  { extractPdf = extractPdfInWorker }: AttachOptions = {}
): Promise<AttachResult> {
  const result: AttachResult = { attached: [], skipped: [] }
  for (const src of paths) {
    const name = basename(src)
    const skip = (reason: string): void => {
      result.skipped.push({ name, reason } satisfies SkippedFile)
    }

    let size: number
    try {
      const info = await stat(src)
      if (!info.isFile()) {
        skip('not a file')
        continue
      }
      size = info.size
    } catch {
      skip("couldn't be read")
      continue
    }
    if (size > MAX_FILE_BYTES) {
      skip(`larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`)
      continue
    }

    const ext = extname(src).toLowerCase()
    let text: string | null = null
    let pageCount: number | null = null
    try {
      if (TEXT_EXTENSIONS.has(ext)) {
        text = await readFile(src, 'utf8')
      } else if (ext === '.pdf') {
        const pdf = await extractPdf(src)
        if (pdf) {
          text = pdf.text
          pageCount = pdf.pageCount
        }
      }
    } catch {
      skip("couldn't be read")
      continue
    }
    if (text) text = clipToPages(text, MAX_MATERIAL_TEXT_CHARS).text

    const stored = join(materialsDir, `${crypto.randomUUID()}${ext}`)
    try {
      await copyFile(src, stored)
      const id = addFileMaterial(db, goalId, {
        name,
        filePath: basename(stored),
        mimeType: MIME[ext] ?? null,
        sizeBytes: size,
        text,
        pageCount
      })
      result.attached.push({ id, name, pageCount, hasText: !!text?.trim() })
    } catch (err) {
      console.warn('[attach] failed to save', name, err)
      await rm(stored, { force: true })
      skip("couldn't be saved")
    }
  }
  return result
}

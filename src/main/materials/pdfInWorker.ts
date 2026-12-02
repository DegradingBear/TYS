import { Worker } from 'worker_threads'
// electron-vite builds the worker as its own entry and gives us its path.
import workerPath from './pdfWorker?modulePath'
import type { ExtractedPdf, PdfExtractor } from './pdf'

/** Give up on a PDF that takes longer than this (it's attached without text). */
const TIMEOUT_MS = 120_000

/** Extracts a PDF's text in a worker thread. Resolves null on failure or timeout. */
export const extractPdfInWorker: PdfExtractor = (path) =>
  new Promise<ExtractedPdf | null>((resolve) => {
    const worker = new Worker(workerPath, { workerData: { path } })
    let settled = false
    const finish = (result: ExtractedPdf | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      void worker.terminate()
      resolve(result)
    }
    const timer = setTimeout(() => {
      console.warn(`[pdf] extraction timed out after ${TIMEOUT_MS / 1000}s: ${path}`)
      finish(null)
    }, TIMEOUT_MS)
    worker.once('message', (result: ExtractedPdf | null) => finish(result))
    worker.once('error', (err) => {
      console.warn('[pdf] worker error:', err)
      finish(null)
    })
    worker.once('exit', () => finish(null))
  })

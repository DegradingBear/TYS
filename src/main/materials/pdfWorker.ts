/**
 * Worker-thread entry: extracts a PDF's text off the main process, so parsing a large
 * PDF doesn't freeze IPC (and with it the whole UI). Started by pdfInWorker.ts.
 */
import { readFile } from 'fs/promises'
import { parentPort, workerData } from 'worker_threads'
import { extractPdfText } from './pdf'

void (async () => {
  const { path } = workerData as { path: string }
  try {
    parentPort!.postMessage(await extractPdfText(await readFile(path)))
  } catch (err) {
    console.warn('[pdf worker] failed:', err)
    parentPort!.postMessage(null)
  }
})()

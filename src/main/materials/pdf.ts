/** Page separator inside a material's extracted text. */
export const PAGE_BREAK = '\f'

export interface ExtractedPdf {
  /** Text of every page, joined with PAGE_BREAK. */
  text: string
  pageCount: number
}

/** Extracts a PDF's text from a file path; null when it has no extractable text. */
export type PdfExtractor = (path: string) => Promise<ExtractedPdf | null>

/**
 * Extracts the text of a PDF, page by page. Returns null if the file can't be parsed
 * (attaching should still succeed; the material just has no text).
 *
 * CPU-heavy: in the app this runs in a worker thread (see pdfInWorker.ts), not in the
 * main process.
 */
export async function extractPdfText(data: Uint8Array): Promise<ExtractedPdf | null> {
  try {
    // unpdf is ESM-only; load it lazily from the CommonJS bundle.
    const { extractText, getDocumentProxy } = await import('unpdf')
    // pdf.js may detach the buffer it's given, so hand it a copy.
    const pdf = await getDocumentProxy(new Uint8Array(data))
    const { totalPages, text } = await extractText(pdf, { mergePages: false })
    return {
      text: text.map((page) => page.replace(/\f/g, ' ').trim()).join(PAGE_BREAK),
      pageCount: totalPages
    }
  } catch (err) {
    console.warn('[pdf] text extraction failed:', err)
    return null
  }
}

/**
 * Shortens text to at most `maxChars`, keeping whole pages (pages are separated by
 * PAGE_BREAK) so page numbers stay correct. Only a single page longer than the limit is
 * cut mid-page. Returns the text and how many pages it keeps.
 */
export function clipToPages(text: string, maxChars: number): { text: string; pages: number } {
  const pages = text.split(PAGE_BREAK)
  if (text.length <= maxChars) return { text, pages: pages.length }
  let length = 0
  let kept = 0
  for (const page of pages) {
    const next = length + (kept ? PAGE_BREAK.length : 0) + page.length
    if (next > maxChars) break
    length = next
    kept++
  }
  if (!kept) return { text: pages[0].slice(0, maxChars), pages: 1 }
  return { text: pages.slice(0, kept).join(PAGE_BREAK), pages: kept }
}

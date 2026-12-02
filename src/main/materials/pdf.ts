/** Page separator inside a material's extracted text. */
export const PAGE_BREAK = '\f'

export interface ExtractedPdf {
  /** Text of every page, joined with PAGE_BREAK. */
  text: string
  pageCount: number
}

/**
 * Extracts the text of a PDF, page by page. Returns null if the file can't be parsed
 * (attaching should still succeed; the material just has no text).
 */
export async function extractPdfText(data: Uint8Array): Promise<ExtractedPdf | null> {
  try {
    // unpdf is ESM-only; load it lazily from the CommonJS main bundle.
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

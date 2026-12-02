import { describe, expect, it } from 'vitest'
import { extractPdfText, PAGE_BREAK } from './pdf'
import { makeTestPdf } from './testPdf'

describe('extractPdfText', () => {
  it('extracts each page, separated by form feeds', async () => {
    const result = await extractPdfText(makeTestPdf(['Question 1 (a) Find x', 'Mark scheme']))
    expect(result).not.toBeNull()
    expect(result!.pageCount).toBe(2)
    const pages = result!.text.split(PAGE_BREAK)
    expect(pages).toEqual(['Question 1 (a) Find x', 'Mark scheme'])
  })

  it('returns null for something that is not a PDF', async () => {
    const result = await extractPdfText(new TextEncoder().encode('not a pdf'))
    expect(result).toBeNull()
  })
})

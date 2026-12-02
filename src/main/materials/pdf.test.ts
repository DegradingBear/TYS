import { describe, expect, it } from 'vitest'
import { clipToPages, extractPdfText, PAGE_BREAK } from './pdf'
import { makeTestPdf } from './testPdf'

describe('extractPdfText', () => {
  it('extracts each page, separated by form feeds', async () => {
    const result = await extractPdfText(makeTestPdf(['Question 1 (a) Find x', 'Mark scheme']))
    expect(result).not.toBeNull()
    expect(result!.pageCount).toBe(2)
    expect(result!.text.split(PAGE_BREAK)).toEqual(['Question 1 (a) Find x', 'Mark scheme'])
  })

  it('returns null for something that is not a PDF', async () => {
    expect(await extractPdfText(new TextEncoder().encode('not a pdf'))).toBeNull()
  })
})

describe('clipToPages', () => {
  const doc = ['aaaa', 'bbbb', 'cccc'].join(PAGE_BREAK) // 14 chars

  it('leaves short text alone', () => {
    expect(clipToPages(doc, 100)).toEqual({ text: doc, pages: 3 })
  })

  it('cuts on a page boundary', () => {
    expect(clipToPages(doc, 12)).toEqual({ text: ['aaaa', 'bbbb'].join(PAGE_BREAK), pages: 2 })
    expect(clipToPages(doc, 9)).toEqual({ text: ['aaaa', 'bbbb'].join(PAGE_BREAK), pages: 2 })
    expect(clipToPages(doc, 8)).toEqual({ text: 'aaaa', pages: 1 })
  })

  it('cuts mid-page only when the first page alone is too long', () => {
    expect(clipToPages(doc, 2)).toEqual({ text: 'aa', pages: 1 })
    expect(clipToPages('x'.repeat(50), 10)).toEqual({ text: 'x'.repeat(10), pages: 1 })
  })
})

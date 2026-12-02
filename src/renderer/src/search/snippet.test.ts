import { describe, expect, it } from 'vitest'
import { SNIPPET_MARK_END as E, SNIPPET_MARK_START as S } from '../../../shared/search'
import { routeFor } from './routes'
import { snippetParts } from './snippet'

describe('snippetParts', () => {
  it('splits marked hits from surrounding text', () => {
    expect(snippetParts(`…the ${S}cosets${E} of\n\na ${S}group${E}`)).toEqual([
      { text: '…the ', hit: false },
      { text: 'cosets', hit: true },
      { text: ' of a ', hit: false },
      { text: 'group', hit: true }
    ])
  })

  it('keeps HTML as plain text and handles text without hits', () => {
    expect(snippetParts('<b>x</b>')).toEqual([{ text: '<b>x</b>', hit: false }])
    expect(snippetParts('')).toEqual([])
  })
})

describe('routeFor', () => {
  const base = { id: 'x', goalId: 'g', lessonId: 'l', title: '', context: '', snippet: '' }
  it('opens each kind of result in the right place', () => {
    expect(routeFor({ ...base, kind: 'goal' })).toEqual({ page: 'goal', goalId: 'g' })
    expect(routeFor({ ...base, kind: 'lesson' })).toEqual({ page: 'lesson', lessonId: 'l' })
    expect(routeFor({ ...base, kind: 'chat' })).toEqual({ page: 'lesson', lessonId: 'l' })
    expect(routeFor({ ...base, kind: 'plan' })).toEqual({ page: 'plan', goalId: 'g' })
    expect(routeFor({ ...base, kind: 'material' })).toEqual({ page: 'goal-manage', goalId: 'g' })
  })
})

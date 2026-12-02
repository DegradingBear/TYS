import { describe, expect, it, vi } from 'vitest'
import type { ConceptView, PlanItem } from '../../shared/plan'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))

const { planStage, renderConceptMap, renderConversation, renderMaterials } = await import('./state')
const { parseProfileDecision, MAX_PROFILE_CHARS } = await import('../feedback')

const item = (p: Partial<PlanItem>): PlanItem =>
  ({
    id: 'i',
    role: 'assistant',
    kind: 'text',
    content: '',
    data: null,
    createdAt: 0,
    ...p
  }) as PlanItem

describe('planner state', () => {
  it('works out the stage', () => {
    const spectrum = item({
      kind: 'spectrum',
      data: { question: 'q', points: [{ label: 'a', description: '' }] }
    } as Partial<PlanItem>)
    expect(planStage([spectrum], false)).toBe(1)
    const picked = { ...spectrum, data: { ...(spectrum.data as object), selected: 0 } } as PlanItem
    expect(planStage([picked], false)).toBe(2)
    expect(planStage([picked], true)).toBe(4)
  })

  it('renders the concept map from the targets down, once per concept', () => {
    const c = (
      id: string,
      title: string,
      prereqIds: string[],
      extra: Partial<ConceptView> = {}
    ): ConceptView => ({
      id,
      title,
      why: '',
      isTarget: false,
      known: false,
      prereqIds,
      ...extra
    })
    const out = renderConceptMap([
      c('a', 'Lagrange', ['b', 'c'], { isTarget: true }),
      c('b', 'Cosets', ['c']),
      c('c', 'Subgroups', [], { known: true })
    ])
    expect(out).toBe(
      [
        '- Lagrange (a)',
        '  - Cosets (b)',
        '    - Subgroups (c) [known]',
        '  - Subgroups (c) [known] (expanded above)'
      ].join('\n')
    )
  })

  it('leaves activity out of the conversation and shows spectrum choices', () => {
    const out = renderConversation([
      item({ role: 'user', content: 'I did A-level maths' }),
      item({ kind: 'activity', content: 'Searching the web: x' }),
      item({
        kind: 'spectrum',
        data: { question: 'Where are you?', points: [{ label: 'Sets', description: 'basics' }] }
      } as Partial<PlanItem>)
    ])
    expect(out).toContain('Learner: I did A-level maths')
    expect(out).not.toContain('Searching')
    expect(out).toContain('1. Sets: basics')
  })

  it('lists at most 30 materials and points to search for the rest', () => {
    const mats = Array.from({ length: 35 }, (_, i) => ({
      id: `m${i}`,
      kind: 'file' as const,
      name: `paper${i}.pdf`,
      description: 'Past paper',
      preview: null,
      hasText: true,
      mimeType: 'application/pdf',
      sizeBytes: 1,
      pageCount: 12,
      createdAt: 0
    }))
    const out = renderMaterials(mats)
    expect(out).toContain('35 attached')
    expect(out).toContain('… and 5 more')
    expect(out.split('\n').filter((l) => l.startsWith('- m'))).toHaveLength(30)
  })
})

describe('profile updates from feedback', () => {
  it('accepts a well-formed update', () => {
    expect(
      parseProfileDecision('{"action":"update","profile":"Prefers worked examples."}', '')
    ).toBe('Prefers worked examples.')
  })
  it('ignores "none", malformed replies, no-ops and bloated profiles', () => {
    expect(parseProfileDecision('{"action":"none"}', 'x')).toBeNull()
    expect(parseProfileDecision('sure! here you go', 'x')).toBeNull()
    expect(parseProfileDecision('{"action":"update","profile":"same"}', 'same')).toBeNull()
    const big = 'a'.repeat(MAX_PROFILE_CHARS + 1)
    expect(parseProfileDecision(`{"action":"update","profile":"${big}"}`, '')).toBeNull()
  })
  it('tolerates text around the JSON', () => {
    expect(parseProfileDecision('Here:\n{"action":"update","profile":"Short."}\n', '')).toBe(
      'Short.'
    )
  })
})

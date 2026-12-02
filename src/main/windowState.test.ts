import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, screen: {} }))
const { isReachable, parseWindowState } = await import('./windowState')

const laptop = { x: 0, y: 0, width: 1440, height: 875 }
const external = { x: 1440, y: -200, width: 2560, height: 1415 }

describe('window state', () => {
  it('accepts bounds on any current display', () => {
    expect(isReachable({ x: 100, y: 50, width: 1200, height: 800 }, [laptop])).toBe(true)
    expect(isReachable({ x: 2000, y: 0, width: 1200, height: 800 }, [laptop, external])).toBe(true)
  })

  it('rejects bounds left on an unplugged display or with the title bar out of reach', () => {
    expect(isReachable({ x: 2000, y: 0, width: 1200, height: 800 }, [laptop])).toBe(false)
    expect(isReachable({ x: 1400, y: 50, width: 1200, height: 800 }, [laptop])).toBe(false) // 40px visible
    expect(isReachable({ x: 100, y: -500, width: 1200, height: 800 }, [laptop])).toBe(false)
  })

  it('parses only well-formed saved state', () => {
    const good = { bounds: { x: 10, y: 20, width: 900, height: 700 }, maximized: true }
    expect(parseWindowState(good, [laptop])).toEqual(good)
    expect(parseWindowState({ bounds: { x: 'a' }, maximized: false }, [laptop])).toBeNull()
    expect(parseWindowState(null, [laptop])).toBeNull()
  })
})

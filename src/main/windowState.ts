/**
 * Remembers the main window's size, position and maximized state between launches, in
 * userData/window-state.json. Per machine, so it isn't part of settings.json.
 */
import { app, screen, type BrowserWindow, type Rectangle } from 'electron'
import { readFileSync } from 'fs'
import { writeFile } from 'fs/promises'
import { join } from 'path'
import { z } from 'zod'

export interface WindowState {
  bounds: Rectangle
  maximized: boolean
}

const Saved = z.object({
  bounds: z.object({
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int().positive(),
    height: z.number().int().positive()
  }),
  maximized: z.boolean()
})

/** How much of the title bar must be on a display for saved bounds to be used. */
const MIN_VISIBLE = { width: 100, height: 40 }
const SAVE_DELAY_MS = 500

const statePath = (): string => join(app.getPath('userData'), 'window-state.json')

/**
 * True when enough of the window's top edge lies on one of `displays` (their work areas) to
 * grab and move it. Saved bounds from a monitor that's since been unplugged fail this.
 */
export function isReachable(bounds: Rectangle, displays: Rectangle[]): boolean {
  const top = { x: bounds.x, y: bounds.y, width: bounds.width, height: MIN_VISIBLE.height }
  return displays.some((d) => {
    const w = Math.min(top.x + top.width, d.x + d.width) - Math.max(top.x, d.x)
    const h = Math.min(top.y + top.height, d.y + d.height) - Math.max(top.y, d.y)
    return w >= MIN_VISIBLE.width && h >= MIN_VISIBLE.height
  })
}

/** Parses saved state, dropping it if it's malformed or off every display. */
export function parseWindowState(raw: unknown, displays: Rectangle[]): WindowState | null {
  const parsed = Saved.safeParse(raw)
  if (!parsed.success) return null
  return isReachable(parsed.data.bounds, displays) ? parsed.data : null
}

/** The saved state, if there is one that still fits the current displays. */
export function loadWindowState(): WindowState | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(statePath(), 'utf8'))
    return parseWindowState(
      raw,
      screen.getAllDisplays().map((d) => d.workArea)
    )
  } catch {
    return null // first launch or unreadable file: use the defaults
  }
}

/** Saves the window's state (debounced) whenever it's moved, resized, maximized or closed. */
export function trackWindowState(win: BrowserWindow): void {
  let timer: NodeJS.Timeout | null = null
  const save = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
    // getNormalBounds: the size to restore to, even while maximized.
    const state: WindowState = { bounds: win.getNormalBounds(), maximized: win.isMaximized() }
    writeFile(statePath(), JSON.stringify(state)).catch((err) =>
      console.error('[window-state]', err)
    )
  }
  const later = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(save, SAVE_DELAY_MS)
  }
  win.on('resize', later)
  win.on('move', later)
  win.on('maximize', later)
  win.on('unmaximize', later)
  win.on('close', save)
}

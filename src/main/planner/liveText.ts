import type { Conn } from '../db/conn'
import * as plan from '../db/planRepo'

/** How often in-progress agent text is written to the database while it streams. */
export const SAVE_INTERVAL_MS = 2000

/**
 * Rate-limits saving streamed text: `due()` says whether it's time to save again. Shared
 * by the planner's live message (below) and the lesson writer's draft.
 */
export class SaveThrottle {
  /** -Infinity: the first save is always due. */
  private last = -Infinity

  constructor(private readonly now: () => number = Date.now) {}

  /** True (and restarts the interval) if `force` or SAVE_INTERVAL_MS has passed. */
  due(force = false): boolean {
    if (!force && this.now() - this.last < SAVE_INTERVAL_MS) return false
    this.last = this.now()
    return true
  }

  reset(): void {
    this.last = -Infinity
  }
}

/**
 * The planner message currently being streamed. It is saved as a chat item as soon as it
 * has text, re-saved every few seconds while it grows (so little is lost if the app
 * quits), and finalized when the planner moves on to a tool or finishes.
 */
export class LiveText {
  private itemId: string | null = null
  private text = ''
  private readonly throttle: SaveThrottle

  constructor(
    private readonly db: Conn,
    private readonly goalId: string,
    /** The visible text of `itemId` changed. */
    private readonly onUpdate: (itemId: string, text: string) => void,
    /** A new chat item was created. */
    private readonly onNewItem: () => void,
    now: () => number = Date.now
  ) {
    this.throttle = new SaveThrottle(now)
  }

  append(chunk: string): void {
    this.text += chunk
    this.update()
  }

  /** Drops text from the end (a retried step's output, see RunAgentOptions.onStepReset). */
  discard(tail: string): void {
    this.text = this.text.slice(0, Math.max(0, this.text.length - tail.length))
    this.update(true)
  }

  /** Saves the final text (or removes an empty item) and starts a fresh message. */
  finish(): void {
    if (this.itemId) {
      const text = this.text.trim()
      if (text) plan.setPlanItemContent(this.db, this.itemId, text)
      else plan.deletePlanItem(this.db, this.itemId)
      this.onNewItem()
    }
    this.itemId = null
    this.text = ''
    this.throttle.reset()
  }

  private update(forceSave = false): void {
    const text = this.text.trim()
    if (!this.itemId) {
      if (!text) return
      this.itemId = plan.appendPlanItem(this.db, this.goalId, {
        role: 'assistant',
        kind: 'text',
        content: text
      })
      this.throttle.due(true)
      this.onNewItem()
    } else if (this.throttle.due(forceSave)) {
      plan.setPlanItemContent(this.db, this.itemId, text)
    }
    this.onUpdate(this.itemId, text)
  }
}

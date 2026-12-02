import type { Conn } from '../db/conn'
import * as plan from '../db/planRepo'

/** How often in-progress planner text is written to the database while it streams. */
export const SAVE_INTERVAL_MS = 2000

/**
 * The planner message currently being streamed. It is saved as a chat item as soon as it
 * has text, re-saved every few seconds while it grows (so little is lost if the app
 * quits), and finalized when the planner moves on to a tool or finishes.
 */
export class LiveText {
  private itemId: string | null = null
  private text = ''
  private lastSave = 0

  constructor(
    private readonly db: Conn,
    private readonly goalId: string,
    /** The visible text of `itemId` changed. */
    private readonly onUpdate: (itemId: string, text: string) => void,
    /** A new chat item was created. */
    private readonly onNewItem: () => void,
    private readonly now: () => number = Date.now
  ) {}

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
    this.lastSave = 0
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
      this.lastSave = this.now()
      this.onNewItem()
    } else if (forceSave || this.now() - this.lastSave >= SAVE_INTERVAL_MS) {
      plan.setPlanItemContent(this.db, this.itemId, text)
      this.lastSave = this.now()
    }
    this.onUpdate(this.itemId, text)
  }
}

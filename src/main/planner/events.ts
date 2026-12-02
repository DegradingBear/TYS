import { BrowserWindow } from 'electron'
import type { PlanEvent } from '../../shared/plan'

/** Sends a planner event to every window (the plan page subscribes to these). */
export function broadcastPlanEvent(ev: PlanEvent): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.webContents.isDestroyed()) w.webContents.send('plan:event', ev)
  }
}

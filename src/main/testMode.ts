import type { AgentProvider } from './agent/types'
import type { Conn } from './db/conn'
import { isTestGoal } from './db/repo'
import { getSettingsView } from './settings'

/** The provider for AI work on a goal: the scripted fake for test goals, else Settings. */
export async function providerForGoal(db: Conn, goalId: string): Promise<AgentProvider> {
  if (isTestGoal(db, goalId)) return 'fake'
  return (await getSettingsView()).provider
}

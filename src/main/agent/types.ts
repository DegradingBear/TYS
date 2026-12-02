import type { z } from 'zod'
import type { ChatTurn, ProviderId } from '../../shared/chat'

/**
 * A tool the model can call, defined once and run by either provider: the Claude API
 * (as a client tool in a streaming tool loop) or Claude Code (as an in-process MCP tool).
 */
export interface AgentTool<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string
  description: string
  shape: S
  run: (args: z.infer<z.ZodObject<S>>) => string | Promise<string>
  /** The call shows something to the learner and waits for them: the turn ends after it. */
  endsTurn?: boolean
  /** Short label for the activity feed, e.g. 'Reading "Past paper 2023" pages 3-4'. */
  describe?: (args: z.infer<z.ZodObject<S>>) => string
}

export function defineTool<S extends z.ZodRawShape>(tool: AgentTool<S>): AgentTool {
  return tool as unknown as AgentTool
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh'

export interface RunAgentOptions {
  provider: ProviderId
  system: string
  /** The conversation so far, ending with the learner's message. */
  history: ChatTurn[]
  tools: AgentTool[]
  /** Allow web search and web fetch. */
  web: boolean
  effort: Effort
  signal: AbortSignal
  /** Streamed reply text. Separate steps of a multi-step turn are joined with a blank line. */
  onText: (text: string) => void
  /** Called before each tool call (including web searches) with a short label. */
  onActivity?: (label: string) => void
  /** Upper bound on model steps (requests) in one turn. */
  maxSteps?: number
  /** Claude Code only: session to resume, and whether to keep the session for resuming. */
  claudeSession?: { resumeId?: string; persist: boolean }
}

export interface RunAgentResult {
  /** Claude Code session id, when the session is persisted. */
  sessionId?: string
  /** The turn ended because a tool that waits for the learner was called. */
  endedByTool: boolean
}

export const DEFAULT_MAX_STEPS = 40

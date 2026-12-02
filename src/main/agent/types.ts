import { z } from 'zod'
import type { ChatTurn, ProviderId } from '../../shared/chat'

/**
 * How a tool is written: a zod shape plus functions over the parsed arguments. Pass it to
 * `defineTool`, which checks the types and turns it into an `AgentTool`.
 */
export interface AgentToolSpec<S extends z.ZodRawShape> {
  name: string
  description: string
  shape: S
  run: (args: z.infer<z.ZodObject<S>>) => string | Promise<string>
  /** The call shows something to the learner and waits for them: the turn ends after it. */
  endsTurn?: boolean
  /** Short label for the activity feed, e.g. 'Reading "Past paper 2023" pages 3-4'. */
  describe?: (args: z.infer<z.ZodObject<S>>) => string
}

/** Result of validating a model's input for a tool. */
export type PreparedCall =
  { ok: true; label: string; run: () => Promise<string> } | { ok: false; error: string }

/**
 * A tool the model can call, run by either provider: the Claude API (client tool in a
 * streaming tool loop) or Claude Code (in-process MCP tool).
 *
 * The argument type is erased here so tools with different shapes fit in one list:
 * `prepare` validates the raw input against `shape` and closes over the typed spec.
 */
export interface AgentTool {
  name: string
  description: string
  shape: z.ZodRawShape
  endsTurn: boolean
  prepare: (input: unknown) => PreparedCall
}

export function defineTool<S extends z.ZodRawShape>(spec: AgentToolSpec<S>): AgentTool {
  const schema = z.object(spec.shape)
  return {
    name: spec.name,
    description: spec.description,
    shape: spec.shape,
    endsTurn: spec.endsTurn ?? false,
    prepare: (input) => {
      const parsed = schema.safeParse(input ?? {})
      if (!parsed.success) return { ok: false, error: `Invalid input: ${parsed.error.message}` }
      const args = parsed.data
      return {
        ok: true,
        label: spec.describe?.(args) ?? `Using ${spec.name}`,
        run: async () => spec.run(args)
      }
    }
  }
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh'

/** A real provider from Settings, or the scripted fake used for test goals. */
export type AgentProvider = ProviderId | 'fake'

/** What the turn is for. The fake agent picks its script from this. */
export type AgentTask = 'planner' | 'lesson-writer' | 'tutor' | 'profile'

export interface RunAgentOptions {
  provider: AgentProvider
  task: AgentTask
  system: string
  /** The conversation so far, ending with the learner's message. */
  history: ChatTurn[]
  tools: AgentTool[]
  /** Allow web search and web fetch. */
  web: boolean
  effort: Effort
  signal: AbortSignal
  /**
   * Streamed reply text, live. Separate steps of a multi-step turn are joined with a
   * blank line.
   */
  onText: (text: string) => void
  /**
   * A step was retried (dropped connection, unparseable streamed tool input), so the
   * text streamed during it is void: `discarded` is exactly the text passed to `onText`
   * since the step began. Callers that accumulate text must remove it from the end of
   * what they have, e.g. `reply = reply.slice(0, reply.length - discarded.length)`, and
   * update anything already shown. Without this callback, the retried text is repeated.
   */
  onStepReset?: (discarded: string) => void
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
  /**
   * The final reply hit the output-token limit and is cut off mid-text. The text is still
   * delivered; callers should tell the learner (e.g. append "(reply cut off)").
   */
  truncated: boolean
}

export const DEFAULT_MAX_STEPS = 40

/** Activity-feed label for a web search or fetch, shared by both providers. */
export function describeWebTool(kind: 'search' | 'fetch', input: unknown): string {
  const { query, url } = (input ?? {}) as { query?: unknown; url?: unknown }
  if (kind === 'search') {
    return typeof query === 'string' && query ? `Searching the web: ${query}` : 'Searching the web'
  }
  return typeof url === 'string' && url ? `Reading ${url}` : 'Reading a web page'
}

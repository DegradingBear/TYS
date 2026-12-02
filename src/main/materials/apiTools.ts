import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { BetaRunnableTool } from '@anthropic-ai/sdk/lib/tools/BetaRunnableTool'
import { z } from 'zod'
import type { Db } from '../db/client'
import { createMaterialsToolkit } from './toolkit'
import { MATERIAL_TOOL_SPECS } from './tools'

/**
 * ONE goal's materials as Claude API tools, for the API provider.
 *
 * With the SDK tool runner (recommended), pass them straight in:
 *
 *   client.beta.messages.toolRunner({ model, max_tokens, tools: materialsApiTools(db, goalId), messages })
 *
 * The runner validates each input against the Zod schema before calling `run`.
 * For a manual (e.g. streaming) loop, send the same tool objects as `tools` and answer
 * each `tool_use` block with `executeMaterialsTool(...)`.
 */
export function materialsApiTools(db: Db, goalId: string): BetaRunnableTool<unknown>[] {
  const kit = createMaterialsToolkit(db, goalId)
  return MATERIAL_TOOL_SPECS.map((spec) =>
    betaZodTool({
      name: spec.name,
      description: spec.description,
      inputSchema: z.object(spec.shape),
      run: (args) => spec.run(kit, args)
    })
  ) as BetaRunnableTool<unknown>[]
}

/**
 * Runs one materials tool call from a manual Messages API loop. Validates the model's
 * input first; returns the text for a `tool_result` block and whether it is an error.
 */
export function executeMaterialsTool(
  db: Db,
  goalId: string,
  name: string,
  input: unknown
): { content: string; isError: boolean } {
  const spec = MATERIAL_TOOL_SPECS.find((t) => t.name === name)
  if (!spec) return { content: `Unknown tool "${name}".`, isError: true }
  const parsed = z.object(spec.shape).safeParse(input ?? {})
  if (!parsed.success) {
    return { content: `Invalid input for ${name}: ${parsed.error.message}`, isError: true }
  }
  return { content: spec.run(createMaterialsToolkit(db, goalId), parsed.data), isError: false }
}

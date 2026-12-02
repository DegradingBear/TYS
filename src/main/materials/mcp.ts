import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import type { Db } from '../db/client'
import { createMaterialsToolkit } from './toolkit'
import { MATERIAL_TOOL_SPECS } from './tools'

export const MATERIALS_MCP_SERVER = 'materials'

/** Tool names as Claude Code sees them, for `allowedTools`. */
export const MATERIALS_MCP_TOOL_NAMES = MATERIAL_TOOL_SPECS.map(
  (t) => `mcp__${MATERIALS_MCP_SERVER}__${t.name}`
)

/**
 * In-process MCP server exposing ONE goal's materials to the Claude Code provider.
 *
 * How a planner/lesson creator attaches it (Agent SDK `query()` options):
 *
 *   const materials = await createMaterialsMcpServer(db, goalId)
 *   query({ prompt, options: {
 *     tools: [],                                   // no built-in tools (shell, files…)
 *     mcpServers: { [MATERIALS_MCP_SERVER]: materials },
 *     allowedTools: MATERIALS_MCP_TOOL_NAMES,      // pre-approve the read-only tools
 *     maxTurns: …                                  // > 1, so the model can call tools
 *   } })
 *
 * The tools are read-only and scoped to `goalId`; the model decides whether to use them.
 */
export async function createMaterialsMcpServer(
  db: Db,
  goalId: string
): Promise<McpSdkServerConfigWithInstance> {
  // The Agent SDK is ESM-only; load it lazily from the CommonJS main bundle.
  const { createSdkMcpServer, tool } = await import('@anthropic-ai/claude-agent-sdk')
  const kit = createMaterialsToolkit(db, goalId)
  return createSdkMcpServer({
    name: MATERIALS_MCP_SERVER,
    version: '1.0.0',
    instructions:
      "Read-only access to the material the learner attached to this goal (past papers, mark schemes, notes). Use it when the learner's own material would make the result better.",
    tools: MATERIAL_TOOL_SPECS.map((spec) =>
      tool(
        spec.name,
        spec.description,
        spec.shape,
        async (args) => ({ content: [{ type: 'text', text: spec.run(kit, args) }] }),
        { annotations: { readOnlyHint: true } }
      )
    )
  })
}

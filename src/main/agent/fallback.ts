import type Anthropic from '@anthropic-ai/sdk'

type Block = Anthropic.Beta.BetaContentBlock
type ToolUse = Anthropic.Beta.BetaToolUseBlock

/** Server-side tool calls and the result types that pair with them by `tool_use_id`. */
const SERVER_CALL_TYPES = new Set(['server_tool_use', 'mcp_tool_use'])

/**
 * Prepares an assistant turn that used server-side refusal fallback (`fallbacks`) for
 * sending back to the API, and picks the tool calls to run.
 *
 * Per the API's rules for echoing fallback turns: before the turn's final `fallback`
 * block, only text blocks and paired server-tool call/result blocks are kept; thinking,
 * client `tool_use` blocks (never run, no `tool_result` sent), unpaired server-tool calls
 * and unknown block types are dropped. The `fallback` block stays where it was, and
 * everything after it is kept as-is. Without a `fallback` block the turn is unchanged.
 */
export function prepareTurn(content: Block[]): { echo: Block[]; toolUses: ToolUse[] } {
  const boundary = content.map((b) => b.type).lastIndexOf('fallback')
  const isToolUse = (b: Block): b is ToolUse => b.type === 'tool_use'
  if (boundary < 0) return { echo: content, toolUses: content.filter(isToolUse) }

  const before = content.slice(0, boundary)
  const after = content.slice(boundary)
  const resultIds = new Set(before.flatMap((b) => (resultToolUseId(b) ? [resultToolUseId(b)] : [])))
  const keptCalls = new Set<string>()
  const keep = (b: Block): boolean => {
    if (b.type === 'text') return true
    if (SERVER_CALL_TYPES.has(b.type) && 'id' in b && resultIds.has(b.id)) {
      keptCalls.add(b.id)
      return true
    }
    return false
  }
  const keptBefore = before.filter(keep)
  // Results are kept only when their call was kept (both sides of the pair, or neither).
  const pairedResults = before.filter((b) => {
    const id = resultToolUseId(b)
    return id !== null && keptCalls.has(id)
  })
  const echo = before.filter((b) => keptBefore.includes(b) || pairedResults.includes(b))
  return { echo: [...echo, ...after], toolUses: after.filter(isToolUse) }
}

/** The `tool_use_id` of a server-side tool result block (`*_tool_result`), else null. */
function resultToolUseId(b: Block): string | null {
  if (!b.type.endsWith('_tool_result') || !('tool_use_id' in b)) return null
  return typeof b.tool_use_id === 'string' ? b.tool_use_id : null
}

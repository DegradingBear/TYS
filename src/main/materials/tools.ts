import { z } from 'zod'
import {
  DEFAULT_READ_CHARS,
  DEFAULT_SEARCH_LIMIT,
  MAX_READ_CHARS,
  MAX_SEARCH_LIMIT,
  type MaterialsToolkit
} from './toolkit'

/**
 * The materials tools, defined once. `mcp.ts` (Claude Code provider) and `apiTools.ts`
 * (Claude API provider) both build their tools from these specs.
 */
export interface MaterialToolSpec<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string
  description: string
  shape: S
  run: (kit: MaterialsToolkit, args: z.infer<z.ZodObject<S>>) => string
}

function defineTool<S extends z.ZodRawShape>(spec: MaterialToolSpec<S>): MaterialToolSpec<S> {
  return spec
}

export const listMaterialsTool = defineTool({
  name: 'list_materials',
  description:
    "List every material the learner attached to this goal (past papers, mark schemes, notes, syllabi…): id, name, the learner's description, type, page count and whether its text can be read. Start here to see what exists.",
  shape: {},
  run: (kit) => {
    const items = kit.list()
    return items.length
      ? JSON.stringify(items, null, 2)
      : 'The learner has not attached any materials to this goal.'
  }
})

export const searchMaterialsTool = defineTool({
  name: 'search_materials',
  description:
    "Search this goal's materials by name, description and contents (case-insensitive). Matches in a name or the learner's description rank above matches in the text. Returns material ids with a short snippet and, for PDFs, the page of the first match. Use read_material to read one.",
  shape: {
    query: z.string().min(1).describe('Words to look for, e.g. "past paper 2023" or "projectile"'),
    limit: z
      .number()
      .int()
      .min(1)
      .max(MAX_SEARCH_LIMIT)
      .optional()
      .describe(`Maximum results (default ${DEFAULT_SEARCH_LIMIT})`)
  },
  run: (kit, { query, limit }) => {
    const hits = kit.search(query, limit)
    return hits.length ? JSON.stringify(hits, null, 2) : `No materials match "${query}".`
  }
})

export const readMaterialTool = defineTool({
  name: 'read_material',
  description:
    'Read the text of one material in this goal. For PDFs, pass `pages` to read only part of it (long documents are truncated at max_chars). Text is extracted from the file, so equations and diagrams may be incomplete.',
  shape: {
    material_id: z.string().min(1).describe('Id from list_materials or search_materials'),
    pages: z
      .string()
      .optional()
      .describe('PDF pages to read, 1-based: "3", "2-4" or "1,3-5". Omit to read from the start.'),
    max_chars: z
      .number()
      .int()
      .min(1000)
      .max(MAX_READ_CHARS)
      .optional()
      .describe(`Maximum characters to return (default ${DEFAULT_READ_CHARS})`)
  },
  run: (kit, { material_id, pages, max_chars }) =>
    kit.read(material_id, { pages, maxChars: max_chars })
})

export const MATERIAL_TOOL_SPECS: MaterialToolSpec[] = [
  listMaterialsTool,
  searchMaterialsTool,
  readMaterialTool
] as unknown as MaterialToolSpec[]

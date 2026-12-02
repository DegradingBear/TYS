import { z } from 'zod'
import { defineTool, type AgentTool } from '../agent/types'
import type { Conn } from '../db/conn'
import {
  createMaterialsToolkit,
  DEFAULT_READ_CHARS,
  DEFAULT_SEARCH_LIMIT,
  MAX_READ_CHARS,
  MAX_SEARCH_LIMIT,
  type MaterialsToolkit
} from './toolkit'

/**
 * One goal's materials as agent tools (for the tutor, planner and lesson writer). The
 * model decides when to use them; nothing is put in its prompt by default.
 */
export function materialsAgentTools(db: Conn, goalId: string): AgentTool[] {
  return materialsTools(createMaterialsToolkit(db, goalId))
}

/** The three materials tools over a toolkit (already scoped to one goal). */
export function materialsTools(kit: MaterialsToolkit): AgentTool[] {
  return [
    defineTool({
      name: 'list_materials',
      description:
        "List every material the learner attached to this goal (past papers, mark schemes, notes, syllabi…): id, name, the learner's description, type, page count and whether its text can be read. Start here to see what exists.",
      shape: {},
      describe: () => 'Looking through the attached materials',
      run: () => {
        const items = kit.list()
        return items.length
          ? JSON.stringify(items, null, 2)
          : 'The learner has not attached any materials to this goal.'
      }
    }),

    defineTool({
      name: 'search_materials',
      description:
        "Search this goal's materials by name, description and contents (case-insensitive). Matches in a name or the learner's description rank above matches in the text. Returns material ids with a short snippet and, for PDFs, the page of the first match. Use read_material to read one.",
      shape: {
        query: z
          .string()
          .min(1)
          .describe('Words to look for, e.g. "past paper 2023" or "projectile"'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_SEARCH_LIMIT)
          .optional()
          .describe(`Maximum results (default ${DEFAULT_SEARCH_LIMIT})`)
      },
      describe: ({ query }) => `Searching materials for "${query}"`,
      run: ({ query, limit }) => {
        const hits = kit.search(query, limit)
        return hits.length ? JSON.stringify(hits, null, 2) : `No materials match "${query}".`
      }
    }),

    defineTool({
      name: 'read_material',
      description:
        'Read the text of one material in this goal. For PDFs, pass `pages` to read only part of it (long documents are truncated at max_chars). Text is extracted from the file, so equations and diagrams may be incomplete.',
      shape: {
        material_id: z.string().min(1).describe('Id from list_materials or search_materials'),
        pages: z
          .string()
          .optional()
          .describe(
            'PDF pages to read, 1-based: "3", "2-4" or "1,3-5". Omit to read from the start.'
          ),
        max_chars: z
          .number()
          .int()
          .min(1000)
          .max(MAX_READ_CHARS)
          .optional()
          .describe(`Maximum characters to return (default ${DEFAULT_READ_CHARS})`)
      },
      describe: ({ material_id, pages }) =>
        `Reading "${kit.nameOf(material_id) ?? 'a material'}"${pages ? `, pages ${pages}` : ''}`,
      run: ({ material_id, pages, max_chars }) =>
        kit.read(material_id, { pages, maxChars: max_chars })
    })
  ]
}

/** A line telling the model that materials exist and how to get at them (or nothing). */
export function materialsNote(count: number): string {
  if (!count) return ''
  return `The learner has attached ${count} material${count === 1 ? '' : 's'} to this goal (for example past papers, mark schemes or notes). They are not included here. If they would help, use search_materials or list_materials to find relevant ones by their descriptions, then read_material to read only the parts you need.`
}

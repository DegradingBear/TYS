import type { Db } from '../db/client'
import { defineTool, type AgentTool } from '../agent/types'
import { createMaterialsToolkit } from './toolkit'
import { listMaterialsTool, readMaterialTool, searchMaterialsTool } from './tools'

/**
 * One goal's materials as agent tools (for the tutor, planner and lesson writer). The
 * model decides when to use them; nothing is put in its prompt by default.
 */
export function materialsAgentTools(db: Db, goalId: string): AgentTool[] {
  const kit = createMaterialsToolkit(db, goalId)
  const nameOf = (id: string): string => kit.list().find((m) => m.id === id)?.name ?? 'a material'
  return [
    defineTool({
      ...listMaterialsTool,
      run: (args) => listMaterialsTool.run(kit, args),
      describe: () => 'Looking through the attached materials'
    }),
    defineTool({
      ...searchMaterialsTool,
      run: (args) => searchMaterialsTool.run(kit, args),
      describe: (a) => `Searching materials for "${a.query}"`
    }),
    defineTool({
      ...readMaterialTool,
      run: (args) => readMaterialTool.run(kit, args),
      describe: (a) => `Reading "${nameOf(a.material_id)}"${a.pages ? `, pages ${a.pages}` : ''}`
    })
  ]
}

/** A line telling the model that materials exist and how to get at them (or nothing). */
export function materialsNote(count: number): string {
  if (!count) return ''
  return `The learner has attached ${count} material${count === 1 ? '' : 's'} to this goal (for example past papers, mark schemes or notes). They are not included here. If they would help, use search_materials or list_materials to find relevant ones by their descriptions, then read_material to read only the parts you need.`
}

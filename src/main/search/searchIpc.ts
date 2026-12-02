import { z } from 'zod'
import { getDb } from '../db'
import { search } from '../db/searchRepo'
import { handle } from '../ipc'

export function registerSearchIpc(): void {
  handle('search:query', z.tuple([z.string().max(500)]), ([query]) => search(getDb(), query))
}

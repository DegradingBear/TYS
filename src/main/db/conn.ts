import type { Db } from './client'

/**
 * The database or an open transaction on it. Repository functions that may run inside
 * another function's transaction take a `Conn` instead of a `Db`.
 */
export type Conn = Db | Parameters<Parameters<Db['transaction']>[0]>[0]

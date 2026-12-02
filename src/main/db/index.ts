import { app } from 'electron'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { DB_FILE } from '../legacyData'
import { openDatabase, type Db } from './client'

let db: Db | null = null

/**
 * Folder holding the SQL migrations: bundled resources when packaged, otherwise the repo's
 * ./drizzle (resolved from the built main bundle in out/main, not the launch directory).
 */
function migrationsFolder(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'drizzle')
    : join(__dirname, '..', '..', 'drizzle')
}

/** The app database (created and migrated on first use) in the user's app data folder. */
export function getDb(): Db {
  if (!db) {
    const dir = app.getPath('userData')
    mkdirSync(dir, { recursive: true })
    db = openDatabase(join(dir, DB_FILE), migrationsFolder())
  }
  return db
}

/** Where attached material files are stored. */
export function materialsDir(): string {
  const dir = join(app.getPath('userData'), 'materials')
  mkdirSync(dir, { recursive: true })
  return dir
}

export function closeDb(): void {
  db?.$client.close()
  db = null
}

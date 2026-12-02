import { existsSync, readdirSync, renameSync, rmdirSync } from 'fs'
import { basename, dirname, join } from 'path'

/** The database file name; before the app was renamed from TYSS to TYS it was tyss.db. */
export const DB_FILE = 'tys.db'
const LEGACY_DB_FILE = 'tyss.db'
/** SQLite keeps these next to the database while it is (or was) open. */
const DB_SUFFIXES = ['', '-wal', '-shm']

/**
 * The app was renamed from TYSS to TYS, which moved its data folder (Electron names it
 * after the app). Moves the old folder's contents into the new one, once: only while the
 * new folder has no database yet. Electron creates the new folder (with a GPU cache)
 * before any app code runs, so entries already there are kept and the old copies left
 * behind. Also renames tyss.db (and its -wal/-shm files) to tys.db.
 *
 * Must run before the database is opened. Never throws: a failed move leaves the old
 * folder in place and the app starts empty.
 */
export function moveLegacyData(userData: string): void {
  try {
    const legacy = legacyFolder(userData)
    if (existsSync(join(userData, DB_FILE)) || existsSync(join(userData, LEGACY_DB_FILE))) return
    if (!legacy || !existsSync(join(legacy, LEGACY_DB_FILE))) return
    for (const name of readdirSync(legacy)) {
      if (!existsSync(join(userData, name))) renameSync(join(legacy, name), join(userData, name))
    }
    try {
      rmdirSync(legacy) // only succeeds if everything moved
    } catch {
      // leftovers (e.g. a duplicate GPU cache) stay in the old folder
    }
  } catch (err) {
    console.error('[legacy data]', err)
  }
  renameLegacyDb(userData)
}

/** tyss.db (+ -wal/-shm) → tys.db, if there is an old database and no new one. */
function renameLegacyDb(dir: string): void {
  try {
    if (existsSync(join(dir, DB_FILE)) || !existsSync(join(dir, LEGACY_DB_FILE))) return
    for (const suffix of DB_SUFFIXES) {
      const from = join(dir, LEGACY_DB_FILE + suffix)
      if (existsSync(from)) renameSync(from, join(dir, DB_FILE + suffix))
    }
  } catch (err) {
    console.error('[legacy data]', err)
  }
}

/** …/tys → …/tyss and …/TYS → …/TYSS (dev builds use the package name, packaged the product name). */
function legacyFolder(userData: string): string | null {
  const name = basename(userData)
  if (name.toLowerCase() !== 'tys') return null
  return join(dirname(userData), name + (name === 'TYS' ? 'S' : 's'))
}

import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { moveLegacyData } from './legacyData'

function setup(newName = 'tys', oldName = 'tyss'): { root: string; ud: string; old: string } {
  const root = mkdtempSync(join(tmpdir(), 'tys-legacy-'))
  const ud = join(root, newName)
  const old = join(root, oldName)
  mkdirSync(ud)
  mkdirSync(join(old, 'materials'), { recursive: true })
  writeFileSync(join(old, 'tyss.db'), 'db')
  writeFileSync(join(old, 'tyss.db-wal'), 'wal')
  writeFileSync(join(old, 'materials', 'a.pdf'), 'pdf')
  writeFileSync(join(old, 'settings.json'), '{}')
  return { root, ud, old }
}

describe('moveLegacyData', () => {
  it('moves the old folder into the new one and renames the database', () => {
    const { ud, old } = setup()
    mkdirSync(join(ud, 'GPUCache')) // created by Electron before app code runs
    mkdirSync(join(old, 'GPUCache'))
    moveLegacyData(ud)
    expect(readFileSync(join(ud, 'tys.db'), 'utf8')).toBe('db')
    expect(readFileSync(join(ud, 'tys.db-wal'), 'utf8')).toBe('wal')
    expect(existsSync(join(ud, 'tyss.db'))).toBe(false)
    expect(readFileSync(join(ud, 'materials', 'a.pdf'), 'utf8')).toBe('pdf')
    expect(existsSync(join(ud, 'settings.json'))).toBe(true)
    // The duplicate cache stays behind, so the old folder isn't removed.
    expect(existsSync(join(old, 'GPUCache'))).toBe(true)
  })

  it('removes the old folder when everything moved', () => {
    const { ud, old } = setup()
    moveLegacyData(ud)
    expect(existsSync(old)).toBe(false)
  })

  it('handles the packaged (product name) folders', () => {
    const { ud } = setup('TYS', 'TYSS')
    moveLegacyData(ud)
    expect(existsSync(join(ud, 'tys.db'))).toBe(true)
  })

  it('does nothing once the new folder has a database', () => {
    const { ud, old } = setup()
    writeFileSync(join(ud, 'tys.db'), 'new')
    moveLegacyData(ud)
    expect(readFileSync(join(ud, 'tys.db'), 'utf8')).toBe('new')
    expect(existsSync(join(old, 'tyss.db'))).toBe(true)
  })

  it('ignores folders that are not the app’s', () => {
    const root = mkdtempSync(join(tmpdir(), 'tys-legacy-'))
    const ud = join(root, 'scratch-user-data')
    mkdirSync(ud)
    moveLegacyData(ud)
    expect(existsSync(join(ud, 'tys.db'))).toBe(false)
  })
})

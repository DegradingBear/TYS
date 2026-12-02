import { app, safeStorage } from 'electron'
import { execFile } from 'child_process'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { promisify } from 'util'
import { z } from 'zod'
import { handle, NoArgs } from './ipc'
import { API_MODEL, type ProviderId, type SettingsUpdate, type SettingsView } from '../shared/chat'

interface StoredSettings {
  provider: ProviderId
  /** API key encrypted with the OS keychain (safeStorage), base64. */
  apiKeyEncrypted?: string
}

const DEFAULTS: StoredSettings = { provider: 'api' }

const settingsPath = (): string => join(app.getPath('userData'), 'settings.json')

function load(): StoredSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(readFileSync(settingsPath(), 'utf8')) }
  } catch {
    return { ...DEFAULTS }
  }
}

function save(s: StoredSettings): void {
  writeFileSync(settingsPath(), JSON.stringify(s, null, 2), { mode: 0o600 })
}

export function getApiKey(): string | undefined {
  const enc = load().apiKeyEncrypted
  if (!enc || !safeStorage.isEncryptionAvailable()) return undefined
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return undefined
  }
}

export async function getSettingsView(): Promise<SettingsView> {
  const s = load()
  return {
    provider: s.provider,
    hasApiKey: !!s.apiKeyEncrypted,
    claudePath: await findClaudeExecutable(),
    apiModel: API_MODEL
  }
}

const SettingsUpdateSchema: z.ZodType<SettingsUpdate> = z.object({
  provider: z.enum(['api', 'claude-code']).optional(),
  apiKey: z.string().trim().min(1).max(500).nullable().optional()
})

export async function updateSettings(update: SettingsUpdate): Promise<SettingsView> {
  const s = load()
  if (update.provider) s.provider = update.provider
  if (update.apiKey === null) delete s.apiKeyEncrypted
  else if (update.apiKey) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Secure storage is not available on this system, so the key cannot be saved.')
    }
    s.apiKeyEncrypted = safeStorage.encryptString(update.apiKey.trim()).toString('base64')
  }
  save(s)
  return getSettingsView()
}

let cachedClaudePath: string | null | undefined

/**
 * Finds the user's local `claude` executable. Apps launched from the Dock don't inherit
 * the shell's PATH, so check the usual install locations first, then ask a login shell.
 */
export async function findClaudeExecutable(): Promise<string | null> {
  if (cachedClaudePath !== undefined) return cachedClaudePath
  const home = homedir()
  const candidates = [
    join(home, '.local/bin/claude'),
    join(home, '.claude/local/claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude'
  ]
  let found = candidates.find((p) => existsSync(p)) ?? null
  if (!found && process.platform !== 'win32') {
    try {
      const shell = process.env.SHELL || '/bin/zsh'
      const { stdout } = await promisify(execFile)(shell, ['-lc', 'command -v claude'], {
        timeout: 5000
      })
      const p = stdout.trim().split('\n').pop()
      if (p && existsSync(p)) found = p
    } catch {
      // not installed
    }
  }
  cachedClaudePath = found
  return found
}

/** IPC for the Settings dialog. */
export function registerSettingsIpc(): void {
  handle('settings:get', NoArgs, () => getSettingsView())
  handle('settings:update', z.tuple([SettingsUpdateSchema]), ([update]) => updateSettings(update))
}

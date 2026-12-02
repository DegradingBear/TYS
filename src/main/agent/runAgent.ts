import { app } from 'electron'
import { join } from 'path'
import { findClaudeExecutable, getApiKey } from '../settings'
import { runApiAgent } from './apiAgent'
import { runClaudeCodeAgent } from './claudeCodeAgent'
import type { RunAgentOptions, RunAgentResult } from './types'

/**
 * Runs one agent turn on the provider chosen in Settings. This is the only file in
 * agent/ that touches Electron or settings; the providers take everything as arguments.
 */
export async function runAgent(opts: RunAgentOptions): Promise<RunAgentResult> {
  if (opts.provider === 'claude-code') {
    return runClaudeCodeAgent({
      ...opts,
      claudePath: await findClaudeExecutable(),
      workDir: join(app.getPath('userData'), 'claude-code')
    })
  }
  return runApiAgent({ ...opts, apiKey: getApiKey() })
}

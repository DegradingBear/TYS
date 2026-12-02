import { findClaudeExecutable, getApiKey } from '../settings'
import { runApiAgent } from './apiAgent'
import { runClaudeCodeAgent } from './claudeCodeAgent'
import type { RunAgentOptions, RunAgentResult } from './types'

/** Runs one agent turn on the provider chosen in Settings. */
export async function runAgent(opts: RunAgentOptions): Promise<RunAgentResult> {
  if (opts.provider === 'claude-code') {
    return runClaudeCodeAgent({ ...opts, claudePath: await findClaudeExecutable() })
  }
  return runApiAgent({ ...opts, apiKey: getApiKey() })
}

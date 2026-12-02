import { existsSync, mkdtempSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { runClaudeCodeAgent } from './claudeCodeAgent'
import { defineTool } from './types'

/**
 * Live smoke test against the locally installed Claude Code (uses its login and quota).
 * Skipped unless LIVE_CLAUDE=1:  LIVE_CLAUDE=1 npx vitest run src/main/agent/claudeCode.live
 */
const claudePath = join(homedir(), '.local/bin/claude')

describe.skipIf(!process.env.LIVE_CLAUDE)('Claude Code (live)', () => {
  it('stops the turn right after a turn-ending tool', { timeout: 120_000 }, async () => {
    let calls = 0
    const ask = defineTool({
      name: 'ask_level',
      description: 'Ask the learner to pick their level. Ends your turn.',
      shape: { question: z.string() },
      endsTurn: true,
      run: () => {
        calls++
        return 'Shown to the learner. End your turn now.'
      }
    })
    const text: string[] = []
    const res = await runClaudeCodeAgent({
      provider: 'claude-code',
      task: 'tutor',
      system: 'You are testing a tool. Call ask_level exactly once, then stop.',
      history: [{ role: 'user', content: 'Please ask me my level using the tool.' }],
      tools: [ask],
      web: false,
      effort: 'low',
      maxSteps: 5,
      signal: new AbortController().signal,
      onText: (t) => text.push(t),
      claudePath: existsSync(claudePath) ? claudePath : null,
      workDir: mkdtempSync(join(tmpdir(), 'tyss-live-'))
    })
    expect(calls).toBe(1)
    expect(res.endedByTool).toBe(true)
  })
})

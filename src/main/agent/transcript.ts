import type { ChatTurn } from '../../shared/chat'

/** Folds earlier turns into one prompt, for a provider call that starts without history. */
export function transcriptPrompt(history: ChatTurn[]): string {
  const last = history[history.length - 1]
  const earlier = history.slice(0, -1)
  if (!earlier.length) return last.content
  const lines = earlier.map((t) => `${t.role === 'user' ? 'Learner' : 'You'}: ${t.content}`)
  return `Our conversation so far:\n<conversation>\n${lines.join('\n\n')}\n</conversation>\n\nThe learner's new message:\n${last.content}`
}

/**
 * The lesson text being written. The writer researches with tools first and writes the
 * lesson as its final message, so only text after the last tool call counts: anything
 * written before a tool call (thinking aloud) is dropped when the next tool starts.
 */
export class LessonDraft {
  private text = ''

  append(chunk: string): void {
    this.text += chunk
  }

  /** A tool call started: whatever was written so far wasn't the lesson. */
  toolStarted(): void {
    this.text = ''
  }

  /** A retried step's text is void (RunAgentOptions.onStepReset). */
  discard(tail: string): void {
    this.text = this.text.slice(0, Math.max(0, this.text.length - tail.length))
  }

  /** The lesson so far, without the blank-line separator the runner puts between steps. */
  get value(): string {
    return this.text.replace(/^\s+/, '')
  }
}

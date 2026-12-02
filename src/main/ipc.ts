import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'

/**
 * The one way to register an IPC handler: arguments are validated against `args` (a zod
 * tuple, one entry per argument) before `fn` runs, and invalid input rejects the call with
 * a readable message instead of a raw ZodError.
 */
export function handle<A extends z.ZodTuple>(
  channel: string,
  args: A,
  fn: (args: z.infer<A>, e: IpcMainInvokeEvent) => unknown
): void {
  ipcMain.handle(channel, (e, ...raw) => {
    const parsed = args.safeParse(raw)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new Error(issue?.message ? `Invalid input: ${issue.message}` : 'Invalid input')
    }
    return fn(parsed.data, e)
  })
}

/** Common argument schemas. */
export const Id = z.string().min(1).max(100)
export const NoArgs = z.tuple([])

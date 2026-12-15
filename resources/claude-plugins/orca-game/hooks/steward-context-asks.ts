// The `orca orchestration ask` calls a session left waiting in the background (ORCA-1753): the
// context steward never compacts while one runs, since its turn end is no task boundary.

const ASK_COMMAND = /\borchestration\s+ask\b/
const TIMEOUT_FLAG = /--timeout-ms(?:=|\s+)['"]?(\d+)/
// Why these numbers: src/shared/orchestration-ask-timeout.ts, which the mod cannot import; the CLI
// clamps a longer ask to the maximum and gives up a grace past it.
const ASK_DEFAULT_TIMEOUT_MS = 600_000
const ASK_MAX_TIMEOUT_MS = 1_800_000
const ASK_GRACE_MS = 60_000

/** Each waiting ask's background task id and when it has surely ended. */
const pending = new Map<string, number>()

/**
 * A main-loop Bash call that left an ask running in the background: asked so, moved there at its
 * timeout or by the person. Its deadline bounds the wait when the task's notification goes unseen.
 */
export function noteBackgroundAsk(command: string | undefined, result: unknown, now: number): void {
  if (command === undefined || !ASK_COMMAND.test(command)) {
    return
  }
  const id: unknown =
    typeof result === 'object' && result !== null
      ? Reflect.get(result, 'backgroundTaskId')
      : undefined
  if (typeof id !== 'string' || id === '') {
    return
  }
  const asked = Number(TIMEOUT_FLAG.exec(command)?.[1] ?? ASK_DEFAULT_TIMEOUT_MS)
  pending.set(id, now + Math.min(asked, ASK_MAX_TIMEOUT_MS) + ASK_GRACE_MS)
}

/** A prompt or turn that carries a task's notification: that ask has ended. */
export function noteAskNotification(text: string): void {
  for (const id of pending.keys()) {
    if (text.includes(`<task-id>${id}</task-id>`)) {
      pending.delete(id)
    }
  }
}

export function isAskWaiting(now: number): boolean {
  for (const [id, until] of pending) {
    if (until <= now) {
      pending.delete(id)
    }
  }
  return pending.size > 0
}

// Why: until the host has this window's panes, it lists no live lead, so a read made earlier must run again (ORCA-1652).
export function createRuntimeGraphPublished() {
  const listeners = new Set<() => void>()
  let published = false
  return {
    on(listener: () => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    note(): void {
      if (published) {
        return
      }
      published = true
      listeners.forEach((listener) => listener())
    }
  }
}

const runtimeGraphPublished = createRuntimeGraphPublished()

/** Runs `listener` once the host first acknowledges this window's panes after a load or reload. */
export const onRuntimeGraphFirstPublished = runtimeGraphPublished.on

export const noteRuntimeGraphPublished = runtimeGraphPublished.note

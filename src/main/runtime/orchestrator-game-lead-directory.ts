import type { GameLeadListing, GameLeadsDeps } from './orchestrator-game-lead-types'

/** A project's lead as `orca game lead` registered it on this Orca host. */
export type GameLeadEntry = {
  projectKey: string
  project: string
  handle: string
  label: string
  at: string
  /** The lead's own worktree, when its CLI sent one; an older CLI does not. */
  worktreeId?: string
}

/**
 * How `orca game leads` lists a live lead; `paneKey` is the pane it answers to now. Why the pane's
 * worktree: a restored lead was registered by no caller, and the panel places it by this (ORCA-1402).
 */
export async function gameLeadListingOf(
  one: GameLeadEntry,
  panes: Pick<GameLeadsDeps, 'paneOf' | 'worktreeOfPane' | 'paneUnreadable'>
): Promise<GameLeadListing> {
  const paneKey = panes.paneOf?.(one.handle) ?? null
  const worktreeId = one.worktreeId ?? (paneKey ? panes.worktreeOfPane?.(paneKey) : null)
  // Why: a lead listed only because its pane cannot be read is the one a client may offer to retire.
  const unproven = await panes.paneUnreadable?.(one.handle).catch(() => true)
  return {
    ...(unproven ? { unproven: true as const } : {}),
    project: one.project,
    label: one.label,
    handle: one.handle,
    since: one.at,
    ...(paneKey ? { paneKey } : {}),
    ...(worktreeId ? { worktreeId } : {})
  }
}

/**
 * The leads on this host. Why registered, not derived: the host cannot tell a lead from any other
 * Claude tab, so a session is a lead only once `game lead` said so. In memory: handles die with the app.
 */
export class GameLeadDirectory {
  private readonly byProject = new Map<string, GameLeadEntry>()

  /** One lead per project, and one project per terminal: the latest registration wins both. */
  register(entry: GameLeadEntry): void {
    for (const [key, one] of this.byProject) {
      if (one.handle === entry.handle) {
        this.byProject.delete(key)
      }
    }
    this.byProject.set(entry.projectKey, entry)
  }

  /** Every registered lead, live or not, for `game retire-lead` to name (ORCA-1479). */
  entries(): GameLeadEntry[] {
    return [...this.byProject.values()]
  }

  forget(projectKey: string): void {
    this.byProject.delete(projectKey)
  }

  live(isLive: (handle: string) => boolean): GameLeadEntry[] {
    return [...this.byProject.values()].filter((one) => isLive(one.handle))
  }

  leadOf(projectKey: string, isLive: (handle: string) => boolean): GameLeadEntry | null {
    const found = this.byProject.get(projectKey)
    return found && isLive(found.handle) ? found : null
  }

  /** Lead handle to the name a reader knows it by. */
  labelsOf(isLive: (handle: string) => boolean): Record<string, string> {
    return Object.fromEntries(
      this.live(isLive).map((one) => [one.handle, one.label || one.project])
    )
  }
}

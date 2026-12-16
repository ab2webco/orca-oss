import type { GameBoardCaller } from './orchestrator-game-board'
import {
  UNPLACED_PROJECT,
  duplicateLeadOf,
  storedLeadOf
} from './orchestrator-game-lead-conversation'
import {
  GameLeadDirectory,
  gameLeadListingOf,
  type GameLeadEntry
} from './orchestrator-game-lead-directory'
import type { GameLeadRecord } from './orchestrator-game-lead-roster'
import { GameLeadRecords } from './orchestrator-game-lead-records'
import { freshLeadRunOf } from './orchestrator-game-lead-run-takeover'
import { resumeStoredLead, type GameLeadParts } from './orchestrator-game-lead-resume'
import {
  gameLeadRetireCandidatesOf,
  gameLeadRetireTargetOf,
  retireGameLead,
  type GameLeadRetireKey,
  type GameLeadRetirement
} from './orchestrator-game-lead-retire'
import type {
  GameLeadListing,
  GameLeadRegistration,
  GameLeadRestoring,
  GameLeadsDeps
} from './orchestrator-game-lead-types'

export type { GameLeadRetirement } from './orchestrator-game-lead-retire'
export type {
  GameLeadListing,
  GameLeadRegistration,
  GameLeadRestoring,
  GameLeadSession
} from './orchestrator-game-lead-types'

// Why: after a restart the lead's pane reconnects after former lead tabs have resumed (ORCA-728).
const RESTORE_GRACE_MS = 120_000
const CLAIM_POLL_MS = 500
const CLAIM_POLLS = 40

/** The leads of this Orca host: `orca game lead` registers one, `orca game leads` lists the live ones. */
export class GameLeads {
  private readonly directory = new GameLeadDirectory()
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly records: GameLeadRecords
  /** Project key to the outgoing lead a `rotate-lead` lets a fresh claim replace while it is open. */
  private readonly rotations = new Map<string, string>()

  constructor(private readonly deps: GameLeadsDeps) {
    this.records = new GameLeadRecords(deps)
  }

  private get leadParts(): GameLeadParts {
    return { directory: this.directory, records: this.records, deps: this.deps }
  }

  /**
   * A member never leads; `registered: false` is a quiet no for it and for a caller Orca cannot place.
   * With `claim`, the project keeps one live lead and a closed lead's conversation reopens; `fresh`
   * retires that conversation instead, so the caller becomes the new lead.
   */
  async register(
    args: GameBoardCaller & { project: string; label: string; claim?: boolean; fresh?: boolean }
  ): Promise<GameLeadRegistration> {
    const project = await this.deps.projectOf(args)
    if (project.isMember || !project.lead) {
      return { registered: false }
    }
    const caller = project.lead.handle
    const callerPane = project.lead.paneKey
    const entryOf = (handle: string) => ({
      projectKey: project.key,
      project: args.project,
      handle,
      label: args.label,
      at: (this.deps.now?.() ?? new Date()).toISOString(),
      ...(args.worktreeId ? { worktreeId: args.worktreeId } : {})
    })
    if (!args.claim || project.key === UNPLACED_PROJECT) {
      const entry = entryOf(caller)
      this.directory.register(entry)
      if (project.key !== UNPLACED_PROJECT) {
        const mine = (await this.deps.sessionOf?.(caller).catch(() => null)) ?? null
        await this.records.remember(entry, callerPane, mine)
      }
      return { registered: true }
    }
    return this.queued(project.key, async () => {
      await this.settle(project.key)
      const live =
        (await this.leadOf(project.key)) ?? (await this.afterRestore(project.key, callerPane))
      const isRotating = args.fresh === true && this.rotations.get(project.key) === live?.handle
      if (live && !this.isCaller(live.handle, caller, callerPane) && !isRotating) {
        await this.deps.focus?.(live.handle).catch(() => undefined)
        return { registered: false, live: { handle: live.handle } }
      }
      const mine = (await this.deps.sessionOf?.(caller).catch(() => null)) ?? null
      let resumeError: string | undefined
      const stored =
        live || args.fresh ? null : await this.deps.sessions?.read(project.key).catch(() => null)
      if (stored && stored.sessionId !== mine?.sessionId) {
        const reopened = await resumeStoredLead(this.leadParts, stored, entryOf)
        if (reopened.resumed || reopened.live) {
          return reopened
        }
        resumeError = reopened.resumeError
      }
      // Why before remember: the roster's record is the outgoing lead's pane until this one replaces it.
      const outgoing = args.fresh
        ? (this.records.kept.get(project.key)?.paneKey ?? null)
        : undefined
      const entry = entryOf(caller)
      this.directory.register(entry)
      await this.records.remember(entry, callerPane, mine)
      if (mine) {
        await this.deps.sessions?.write(project.key, mine).catch(() => undefined)
      } else if (args.fresh) {
        await this.deps.sessions?.clear(project.key).catch(() => undefined)
      }
      const bound = await freshLeadRunOf(this.deps, outgoing, project.key, caller, callerPane)
      return { registered: true, ...(resumeError === undefined ? {} : { resumeError }), ...bound }
    })
  }

  /** Reopens the project's kept lead with no caller pane, as the + menu's Reopen team does (ORCA-717). */
  async reopen(
    args: GameBoardCaller & { project: string; label: string }
  ): Promise<GameLeadRegistration> {
    const project = await this.deps.projectOf(args)
    if (project.isMember || project.key === UNPLACED_PROJECT) {
      return { registered: false }
    }
    return this.queued(project.key, async () => {
      await this.settle(project.key)
      const live = (await this.leadOf(project.key)) ?? (await this.afterRestore(project.key, null))
      if (live) {
        await this.deps.focus?.(live.handle).catch(() => undefined)
        return { registered: false, live: { handle: live.handle } }
      }
      const stored = await this.deps.sessions?.read(project.key).catch(() => null)
      const at = (this.deps.now?.() ?? new Date()).toISOString()
      const entryOf = (handle: string): GameLeadEntry => ({
        projectKey: project.key,
        project: args.project,
        handle,
        label: args.label,
        at
      })
      return stored ? resumeStoredLead(this.leadParts, stored, entryOf) : { registered: false }
    })
  }

  /** The panes that all run the project's lead conversation, when more than one does. */
  duplicateOf(caller: GameBoardCaller): Promise<{ terminals: string[] } | null> {
    return duplicateLeadOf(this.deps, caller)
  }

  private async leadOf(projectKey: string): Promise<{ handle: string } | null> {
    const live = this.directory.leadOf(projectKey, this.deps.isLive)
    return live && (await this.isRunning(live.handle)) ? live : null
  }

  private async isRunning(handle: string): Promise<boolean> {
    return !this.deps.isRunning || (await this.deps.isRunning(handle).catch(() => true))
  }

  /** The project's live lead when it is not the caller, so a second pane does not start one. */
  async leadElsewhere(caller: GameBoardCaller): Promise<string | null> {
    const project = await this.deps.projectOf(caller)
    if (project.isMember || !project.lead || project.key === UNPLACED_PROJECT) {
      return null
    }
    await this.settle(project.key)
    const restoring = this.restoringOf(project.key, project.lead.paneKey)
    const lead =
      (await this.leadOf(project.key))?.handle ??
      (restoring ? this.deps.handleOfPane?.(restoring.paneKey) : null)
    return lead && !this.isCaller(lead, project.lead.handle, project.lead.paneKey) ? lead : null
  }

  // Why the pane too: a restart or account switch re-mints the lead pane's handle while the old one still resolves (ORCA-1221).
  private isCaller(handle: string, caller: string, callerPane: string | null): boolean {
    return handle === caller || (callerPane !== null && this.deps.paneOf?.(handle) === callerPane)
  }

  /** A lead kept from before the restart, not yet back in its own pane, that still leads the project. */
  private restoringOf(projectKey: string, callerPane: string | null): GameLeadRecord | null {
    const one = this.records.pending.get(projectKey)
    const now = (this.deps.now?.() ?? new Date()).getTime()
    return one &&
      one.paneKey !== callerPane &&
      now - (this.records.loadedAt ?? now) < RESTORE_GRACE_MS
      ? one
      : null
  }

  // Why bounded: a claim must answer inside the CLI's request timeout even if the pane never returns.
  private async afterRestore(
    projectKey: string,
    callerPane: string | null
  ): Promise<{ handle: string } | null> {
    const wait = this.deps.wait ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)))
    for (let polls = 0; polls < CLAIM_POLLS && this.restoringOf(projectKey, callerPane); polls++) {
      await wait(CLAIM_POLL_MS)
      await this.settle(projectKey)
    }
    return this.leadOf(projectKey)
  }

  /** The account of the project's kept lead conversation, so a client can offer to reopen the team. */
  storedLeadOf(caller: GameBoardCaller): Promise<{ accountId: string | null } | null> {
    return storedLeadOf(this.deps, caller)
  }

  /**
   * Runs `rotate` while a fresh claim may replace the caller, the project's live lead, before its pane
   * closes (ORCA-1338). Null when the caller is not that lead.
   */
  async rotating<T>(
    caller: GameBoardCaller,
    rotate: (lead: { projectKey: string; outgoing: string }) => Promise<T>
  ): Promise<T | null> {
    const project = await this.deps.projectOf(caller)
    const live = project.lead ? await this.liveLeadOf(project.key) : null
    if (!project.lead || project.isMember || !live) {
      return null
    }
    if (!this.isCaller(live, project.lead.handle, project.lead.paneKey)) {
      return null
    }
    // Why a refusal, not a queue: each rotation opens a tab, and a retry while one runs left extra idle tabs (ORCA-1607).
    if (this.rotations.has(project.key)) {
      throw new Error(
        "A rotation of this project's lead is already running: wait for its answer before asking again."
      )
    }
    this.rotations.set(project.key, live)
    try {
      return await rotate({ projectKey: project.key, outgoing: live })
    } finally {
      this.rotations.delete(project.key)
    }
  }

  /** The project's live lead, for a caller that is no terminal: the person's Inbox. */
  async liveLeadOf(projectKey: string): Promise<string | null> {
    await this.settle(projectKey)
    return (await this.leadOf(projectKey))?.handle ?? null
  }

  async list(): Promise<{ leads: GameLeadListing[]; restoring?: GameLeadRestoring[] }> {
    await this.settle()
    const live = this.directory.live(this.deps.isLive)
    const running = await Promise.all(live.map((one) => this.isRunning(one.handle)))
    // Why: an idle lead never reports agent status, so a client finds its pane only from here (ORCA-1130).
    const leads = await Promise.all(
      live.filter((_, index) => running[index]).map((one) => gameLeadListingOf(one, this.deps))
    )
    const restoring = [...this.records.pending.values()]
      .filter((one) => this.restoringOf(one.projectKey, null) === one)
      .map((one) => ({ project: one.project, paneKey: one.paneKey }))
    return restoring.length > 0 ? { leads, restoring } : { leads }
  }

  /** Forgets a lead whose agent no longer runs: its listing, roster record and kept conversation (ORCA-1479). */
  async retire(key: GameLeadRetireKey): Promise<GameLeadRetirement> {
    await this.settle()
    const all = gameLeadRetireCandidatesOf(
      this.directory.entries(),
      [...this.records.kept.values()],
      this.deps
    )
    const target = await gameLeadRetireTargetOf(all, key, this.deps)
    if (!('projectKey' in target)) {
      return target
    }
    const { projectKey, one } = target
    // Why: its pane may still reattach, SSH later still, with no handle that shows it running.
    if (this.restoringOf(projectKey, null)) {
      return { retired: false, reason: 'restoring' }
    }
    return this.queued(projectKey, () =>
      retireGameLead(this.deps, projectKey, one, async () => {
        this.directory.forget(projectKey)
        await this.records.forget(projectKey)
      })
    )
  }

  /** Lead handle to label, for naming a peer lead in an inbox. */
  labels(): Record<string, string> {
    return this.directory.labelsOf(this.deps.isLive)
  }

  /**
   * Matches leads kept from before a restart to the pane each now answers to. Why on every read: panes
   * come back only after the renderer and the daemon reattach, and an SSH pane later still.
   */
  private async settle(projectKey?: string): Promise<void> {
    await this.records.load()
    let forgot = false
    for (const one of this.records.pending.values()) {
      if (projectKey !== undefined && one.projectKey !== projectKey) {
        continue
      }
      const verdict = await this.restore(one)
      if (verdict === 'wait' || this.records.pending.get(one.projectKey) !== one) {
        continue
      }
      this.records.pending.delete(one.projectKey)
      if (verdict === 'forget') {
        this.records.kept.delete(one.projectKey)
        forgot = true
      }
    }
    if (forgot) {
      await this.records.persist()
    }
  }

  // Why proof and not liveness: a restored lead must be the conversation that ran `game lead` (ORCA-613).
  private async restore(one: GameLeadRecord): Promise<'restored' | 'forget' | 'wait'> {
    const handle = this.deps.handleOfPane?.(one.paneKey) ?? null
    if (!handle || !this.deps.isLive(handle) || !this.deps.paneState) {
      return 'wait'
    }
    // Why the shell first: a pane back at its shell can still report the conversation it last ran.
    const state = await this.deps.paneState(handle).catch(() => 'starting' as const)
    if (state === 'shell') {
      return 'forget'
    }
    const session = (await this.deps.sessionOf?.(handle).catch(() => null)) ?? null
    if (one.sessionId !== null && session !== null) {
      if (session.sessionId !== one.sessionId) {
        return 'forget'
      }
    } else if (state !== 'running') {
      return 'wait'
    }
    if (this.records.pending.get(one.projectKey) !== one) {
      return 'wait'
    }
    const { projectKey, project, label, at } = one
    this.directory.register({ projectKey, project, handle, label, at })
    return 'restored'
  }

  // Why per project: two panes claiming at once would otherwise both resume the closed lead.
  private queued<T>(projectKey: string, work: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(projectKey) ?? Promise.resolve())
      .catch(() => undefined)
      .then(work)
    this.queues.set(projectKey, next)
    return next
  }
}

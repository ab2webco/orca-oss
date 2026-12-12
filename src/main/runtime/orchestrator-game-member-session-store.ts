import { createHash } from 'node:crypto'
import { mkdir, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { durableWriteTempPath, writeFileDurable } from '../durable-file-write'
import {
  hasUnreadableMcpGrant,
  mergeGameMemberSession,
  parseGameMemberSessionsFile,
  serializeGameMemberSessions,
  withoutKeptMemberKey,
  type GameMemberSession,
  type GameMemberSessionPatch,
  type GameMemberSessionsKept,
  type GameMemberSessionsRead
} from '../../shared/orchestrator-game-member-sessions'
import type { GameEffortPlan } from '../../shared/orchestrator-game-effort-plan'
import type { GameStoreNaming } from './orchestrator-game-store-names'

/** Each project's live members, one file per project, so a lead can resume them after a restart. */
export class GameMemberSessionStore {
  // Why per project: two writes to one file must not read the same old list and drop a member.
  private readonly queues = new Map<string, Promise<unknown>>()

  constructor(
    private readonly dirOf: () => string,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly names?: GameStoreNaming
  ) {}

  async read(projectKey: string): Promise<GameMemberSessionsRead> {
    let text: string
    try {
      text = await readFile(this.fileOf(projectKey), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { ok: true, members: [] }
      }
      return { ok: false, reason: `the saved members file cannot be read (${String(error)})` }
    }
    return parseGameMemberSessionsFile(text)
  }

  /** One read and at most one write for every patch. */
  upsert(
    projectKey: string,
    patches: GameMemberSessionPatch | readonly GameMemberSessionPatch[]
  ): Promise<GameMemberSession[]> {
    const list = Array.isArray(patches) ? patches : [patches as GameMemberSessionPatch]
    return this.update(projectKey, (members) => {
      const now = this.now()
      return list.reduce((current, patch) => mergeGameMemberSession(current, patch, now), members)
    })
  }

  /** `known` false when no member was ever launched for the ticket here. */
  async effortPlanOf(
    projectKey: string,
    ticket: string
  ): Promise<{ known: boolean; plan: GameEffortPlan | null }> {
    const read = await this.read(projectKey)
    if (!read.ok) {
      throw new Error(`Plan not read: ${read.reason}`)
    }
    const member = read.members.find((one) => one.ticket === ticket.toUpperCase())
    return { known: Boolean(member), plan: member?.effortPlan ?? null }
  }

  // Why only for a saved member: a plan for a ticket nobody launched would never reach a member.
  async writeEffortPlan(
    projectKey: string,
    ticket: string,
    plan: GameEffortPlan
  ): Promise<GameEffortPlan> {
    const upper = ticket.toUpperCase()
    const members = await this.update(projectKey, (current) => {
      if (!current.some((one) => one.ticket === upper)) {
        throw new Error(`No member is saved for ${upper} in this project; launch it first.`)
      }
      return mergeGameMemberSession(current, { ticket: upper, effortPlan: plan }, this.now())
    })
    return members.find((one) => one.ticket === upper)?.effortPlan ?? plan
  }

  /** `known` false when no member was ever launched for the ticket here; a null grant is all servers;
   *  `unreadable` is a saved grant this Orca cannot read, which is never all servers (ORCA-1669). */
  async mcpGrantOf(
    projectKey: string,
    ticket: string
  ): Promise<{ known: boolean; grant: string[] | null | 'unreadable' }> {
    const read = await this.read(projectKey)
    if (!read.ok) {
      throw new Error(`MCP grant not read: ${read.reason}`)
    }
    const member = read.members.find((one) => one.ticket === ticket.toUpperCase())
    if (hasUnreadableMcpGrant(read.kept, ticket)) {
      return { known: true, grant: 'unreadable' }
    }
    return { known: Boolean(member), grant: member?.mcpGrant ?? null }
  }

  // Why only for a saved member: a grant for a ticket nobody launched would never reach a member.
  async writeMcpGrant(projectKey: string, ticket: string, grant: string[] | null): Promise<void> {
    const upper = ticket.toUpperCase()
    await this.update(
      projectKey,
      (current, kept) => {
        if (!current.some((one) => one.ticket === upper)) {
          throw new Error(`No member is saved for ${upper} in this project; launch it first.`)
        }
        const next = mergeGameMemberSession(current, { ticket: upper, mcpGrant: grant }, this.now())
        // Why a copy: the lead's choice replaces an unreadable grant even when the readable one did not change.
        return next === current && hasUnreadableMcpGrant(kept, upper) ? [...next] : next
      },
      { ticket: upper, key: 'mcpGrant' }
    )
  }

  remove(projectKey: string, tickets: readonly string[]): Promise<GameMemberSession[]> {
    const drop = new Set(tickets.map((ticket) => ticket.toUpperCase()))
    return this.update(projectKey, (members) =>
      members.some((one) => drop.has(one.ticket))
        ? members.filter((one) => !drop.has(one.ticket))
        : members
    )
  }

  /** Drops the members `gone` picks, never by ticket: another worktree may share it. */
  async removeWhere(
    projectKey: string,
    gone: (member: GameMemberSession) => boolean
  ): Promise<string[]> {
    const tickets: string[] = []
    await this.update(projectKey, (members) => {
      const goneMembers = members.filter(gone)
      tickets.push(...goneMembers.map((one) => one.ticket))
      return goneMembers.length > 0 ? members.filter((one) => !goneMembers.includes(one)) : members
    })
    return tickets
  }

  /**
   * Moves a damaged file out of the way, bytes kept, and returns where it went; null when the file
   * is readable or missing. Only the person's discard calls this.
   */
  setAside(projectKey: string): Promise<string | null> {
    return this.queued(projectKey, async () => {
      const read = await this.read(projectKey)
      if (read.ok) {
        return null
      }
      // Why: going back to the newer Orca must find its file where it left it (game-data-migrations).
      if (read.newer) {
        throw new Error(`Left as it is: ${read.reason}. Update Orca to resume these members.`)
      }
      const file = this.fileOf(projectKey)
      const kept = file.replace(/\.json$/, `.unreadable-${Date.now()}.json`)
      await rename(file, kept)
      return kept
    })
  }

  /** `change` returns its input to leave the file as it is. */
  private update(
    projectKey: string,
    change: (
      members: GameMemberSession[],
      kept: GameMemberSessionsKept | undefined
    ) => GameMemberSession[],
    forget?: { ticket: string; key: string }
  ): Promise<GameMemberSession[]> {
    return this.queued(projectKey, async () => {
      const current = await this.read(projectKey)
      if (!current.ok) {
        throw new Error(`Members not saved: ${current.reason}`)
      }
      const next = change(current.members, current.kept)
      if (next === current.members) {
        return current.members
      }
      await mkdir(this.dirOf(), { recursive: true })
      const file = this.fileOf(projectKey)
      // Why durable: this file exists for the crash or reboot that a plain rename can lose.
      await writeFileDurable(
        durableWriteTempPath(file),
        file,
        serializeGameMemberSessions(
          next,
          forget ? withoutKeptMemberKey(current.kept, forget.ticket, forget.key) : current.kept
        )
      )
      return next
    })
  }

  private queued<T>(projectKey: string, run: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(projectKey) ?? Promise.resolve()
    const next = previous.catch(() => undefined).then(run)
    this.queues.set(projectKey, next)
    return next
  }

  private fileOf(projectKey: string): string {
    const name =
      this.names?.nameIn(this.dirOf(), '.members.json', projectKey) ??
      createHash('sha256').update(projectKey).digest('hex').slice(0, 32)
    return join(this.dirOf(), `${name}.members.json`)
  }
}

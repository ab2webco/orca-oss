import { createHash } from 'node:crypto'
import { appendFile, mkdir, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  GAME_STEWARD_TICKET,
  parseGameStewardDecision,
  type GameMemberSteward,
  type GameStewardDecision
} from '../../shared/orchestrator-game-member-steward'
import {
  isSameGameStewardOutcome,
  parseGameStewardOutcome,
  type GameStewardOutcome
} from '../../shared/orchestrator-game-steward-outcome'
import type { GameStoreNaming } from './orchestrator-game-store-names'

const LOG_SUFFIX = '.steward.jsonl'

/** One line of a ticket's durable steward log: a decision and the session that made it. */
export type GameStewardLogEntry = GameStewardDecision & { session: string | null }

const keyOf = (entry: { session: string | null; at: number; moment: string }): string =>
  `${entry.session ?? ''}\0${entry.at}\0${entry.moment}`

function entriesOf(text: string): GameStewardLogEntry[] {
  return text.split('\n').flatMap((line) => {
    try {
      const raw = JSON.parse(line) as { session?: unknown }
      const decision = parseGameStewardDecision(raw)
      const session = typeof raw.session === 'string' ? raw.session : null
      return decision ? [{ ...decision, session }] : []
    } catch {
      return []
    }
  })
}

// Why under its own key: an older build reads the line as a decision missing `at`, and skips it.
function outcomesOf(text: string): GameStewardOutcome[] {
  return text.split('\n').flatMap((line) => {
    try {
      const outcome = parseGameStewardOutcome((JSON.parse(line) as { outcome?: unknown }).outcome)
      return outcome ? [outcome] : []
    } catch {
      return []
    }
  })
}

type KnownLines = { keys: Set<string>; outcomes: Map<string, GameStewardOutcome> }
const KNOWN_FILES_MAX = 100

const knownLinesOf = (text: string): KnownLines => ({
  keys: new Set(entriesOf(text).map(keyOf)),
  outcomes: new Map(outcomesOf(text).map((one) => [one.url, one]))
})

/**
 * Each ticket's steward decisions, one JSONL file per project and ticket (ORCA-1242). Appended,
 * never rewritten: a pane re-sends its latest decisions on every poll, so lines already kept are skipped.
 */
export class GameStewardLog {
  // Why per file: two polls must not both read the old file and append the same line.
  private readonly queues = new Map<string, Promise<unknown>>()
  // Why: the lead's state read sends every member each time; only this Orca writes these files.
  private readonly known = new Map<string, KnownLines>()

  constructor(
    private readonly dirOf: () => string,
    private readonly names?: GameStoreNaming
  ) {}

  /** How many lines it appended; none for a ticket that is not a safe file name part. */
  async append(
    projectKey: string,
    { ticket, session, decisions }: Pick<GameMemberSteward, 'ticket' | 'session' | 'decisions'>
  ): Promise<number> {
    if (!ticket || !GAME_STEWARD_TICKET.test(ticket)) {
      return 0
    }
    const file = this.fileOf(projectKey, ticket)
    return this.queued(file, async () => {
      const kept = await this.knownOf(file)
      const fresh = decisions.filter((one) => !kept.keys.has(keyOf({ ...one, session })))
      if (fresh.length > 0) {
        await mkdir(this.dirOf(), { recursive: true })
        const lines = fresh.map((one) => `${JSON.stringify({ session, ...one })}\n`)
        await appendFile(file, lines.join(''), 'utf8')
        fresh.forEach((one) => kept.keys.add(keyOf({ ...one, session })))
      }
      return fresh.length
    })
  }

  /** Appends the member PR's outcome when it differs from the last one kept for that PR (ORCA-1605). */
  async appendOutcome(
    projectKey: string,
    {
      ticket,
      session,
      outcome
    }: { ticket: string; session: string | null; outcome: GameStewardOutcome }
  ): Promise<number> {
    if (!GAME_STEWARD_TICKET.test(ticket)) {
      return 0
    }
    const file = this.fileOf(projectKey, ticket)
    return this.queued(file, async () => {
      const kept = await this.knownOf(file)
      const last = kept.outcomes.get(outcome.url)
      if (last && isSameGameStewardOutcome(last, outcome)) {
        return 0
      }
      await mkdir(this.dirOf(), { recursive: true })
      await appendFile(file, `${JSON.stringify({ session, outcome })}\n`, 'utf8')
      kept.outcomes.set(outcome.url, outcome)
      return 1
    })
  }

  outcomes(projectKey: string, ticket: string): Promise<GameStewardOutcome[]> {
    const file = this.fileOf(projectKey, ticket)
    return this.queued(file, async () => outcomesOf(await readText(file)))
  }

  /** The tickets this project's log names, under its stable file name or the repo id's older one (ORCA-1605). */
  async tickets(projectKey: string): Promise<string[]> {
    const legacy = createHash('sha256').update(projectKey).digest('hex').slice(0, 32)
    const prefixes = [this.names?.nameIn(this.dirOf(), LOG_SUFFIX, projectKey), legacy]
    const files = await readdir(this.dirOf()).catch(() => [] as string[])
    const tickets = files.flatMap((file) => {
      const prefix = prefixes.find((one) => one && file.startsWith(`${one}.`))
      const ticket =
        prefix && file.endsWith(LOG_SUFFIX) ? file.slice(prefix.length + 1, -LOG_SUFFIX.length) : ''
      return GAME_STEWARD_TICKET.test(ticket) ? [ticket] : []
    })
    return [...new Set(tickets)].sort()
  }

  read(projectKey: string, ticket: string): Promise<GameStewardLogEntry[]> {
    const file = this.fileOf(projectKey, ticket)
    return this.queued(file, async () => entriesOf(await readText(file)))
  }

  /** What the file holds, read once per file; callers hold its queue. */
  private async knownOf(file: string): Promise<KnownLines> {
    const held = this.known.get(file)
    this.known.delete(file)
    const kept: KnownLines = held ?? knownLinesOf(await readText(file))
    this.known.set(file, kept)
    if (this.known.size > KNOWN_FILES_MAX) {
      this.known.delete(this.known.keys().next().value ?? file)
    }
    return kept
  }

  private queued<T>(file: string, run: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(file) ?? Promise.resolve()).catch(() => undefined).then(run)
    this.queues.set(file, next)
    return next
  }

  // Why the ticket in the name is safe: append holds it to [A-Za-z0-9_-].
  private fileOf(projectKey: string, ticket: string): string {
    const suffix = `.${ticket.toUpperCase()}${LOG_SUFFIX}`
    const name =
      this.names?.nameIn(this.dirOf(), suffix, projectKey) ??
      createHash('sha256').update(projectKey).digest('hex').slice(0, 32)
    return join(this.dirOf(), `${name}${suffix}`)
  }
}

async function readText(file: string): Promise<string> {
  return readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return ''
    }
    throw error
  })
}

import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { durableWriteTempPath, writeFileDurable } from '../durable-file-write'

/** The alert keys one lead's watch already printed that still hold. */
export type GameLeadWatchCursor = {
  alerts: string[]
  at: string
}

type Cursors = Record<string, GameLeadWatchCursor>

const KEPT_LEADS = 50
const KEPT_ALERTS = 500

const isCursor = (value: unknown): value is GameLeadWatchCursor => {
  const one = value as Partial<GameLeadWatchCursor> | null
  return (
    Array.isArray(one?.alerts) &&
    one.alerts.every((key) => typeof key === 'string') &&
    typeof one.at === 'string'
  )
}

const cursorsOf = (parsed: unknown): Cursors =>
  parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? Object.fromEntries(Object.entries(parsed).filter(([, one]) => isCursor(one)))
    : {}

/**
 * The cursor of each lead's `game watch --lead`, keyed by its pane, on disk so a watch restarted
 * by an expiry or an Orca restart prints no alert twice (ORCA-1338).
 */
export class GameLeadWatchCursors {
  private cursors: Promise<Cursors> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly dirOf: () => string,
    private readonly now: () => number = Date.now
  ) {}

  async read(key: string): Promise<GameLeadWatchCursor | null> {
    return (await this.readAll())[key] ?? null
  }

  ack(key: string, alerts: readonly string[]): Promise<void> {
    const done = this.queue.then(async () => {
      const current = await this.readAll()
      const one = { alerts: alerts.slice(-KEPT_ALERTS), at: new Date(this.now()).toISOString() }
      const others = Object.entries(current).filter(([other]) => other !== key)
      // Why oldest out: a lead pane long gone keeps no slot from a live one.
      const kept = others.sort(([, a], [, b]) => a.at.localeCompare(b.at)).slice(1 - KEPT_LEADS)
      const next = Object.fromEntries([...kept, [key, one]])
      await mkdir(this.dirOf(), { recursive: true })
      const file = this.fileOf()
      await writeFileDurable(durableWriteTempPath(file), file, JSON.stringify(next))
      this.cursors = Promise.resolve(next)
    })
    this.queue = done.catch(() => undefined)
    return done
  }

  private readAll(): Promise<Cursors> {
    this.cursors ??= readFile(this.fileOf(), 'utf8')
      .then((text) => cursorsOf(JSON.parse(text)))
      .catch(() => ({}))
    return this.cursors
  }

  private fileOf(): string {
    return join(this.dirOf(), 'lead-watch-cursors.json')
  }
}

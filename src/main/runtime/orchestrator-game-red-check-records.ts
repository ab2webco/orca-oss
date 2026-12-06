import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { durableWriteTempPath, writeFileDurable } from '../durable-file-write'
import { withGameRedCheck, type GameRedCheckRecord } from '../../shared/orchestrator-game-red-check'

const isRecord = (value: unknown): value is GameRedCheckRecord => {
  const one = value as Partial<GameRedCheckRecord> | null
  return typeof one?.url === 'string' && typeof one.headSha === 'string' && !!one.summary
}

/** `game red-check` results on this Orca, one per PR head, beside the review records (ORCA-1596). */
export class GameRedCheckRecords {
  private records: Promise<GameRedCheckRecord[]> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly dirOf: () => string) {}

  read(): Promise<GameRedCheckRecord[]> {
    // Why from a resolved promise: a folder that cannot be named reads as no records, not a throw.
    this.records ??= Promise.resolve()
      .then(() => readFile(this.fileOf(), 'utf8'))
      .then((text) => {
        const parsed: unknown = JSON.parse(text)
        return Array.isArray(parsed) ? parsed.filter(isRecord) : []
      })
      .catch(() => [])
    return this.records
  }

  save(record: GameRedCheckRecord): Promise<GameRedCheckRecord[]> {
    const done = this.queue.then(async () => {
      const changed = withGameRedCheck(await this.read(), record)
      await mkdir(this.dirOf(), { recursive: true })
      const file = this.fileOf()
      await writeFileDurable(durableWriteTempPath(file), file, JSON.stringify(changed))
      this.records = Promise.resolve(changed)
      return changed
    })
    this.queue = done.catch(() => undefined)
    return done
  }

  private fileOf(): string {
    return join(this.dirOf(), 'red-checks.json')
  }
}

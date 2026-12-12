import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import {
  orcaMcpServersOf,
  resolveOrcaMcpServerInput,
  type OrcaMcpServer,
  type OrcaMcpServerSaveResult
} from '../shared/orca-mcp-servers'

/**
 * Orca's own MCP servers, in one 0600 JSON file under userData. Why plaintext at 0600: the agents
 * keep the same tokens in their own configs, and new sessions get them in a 0600 config file too.
 */
export class OrcaMcpServersStore {
  // Why a chain: two quick saves must not both read the old list and drop one another.
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly filePath: string) {}

  async list(): Promise<OrcaMcpServer[]> {
    try {
      return orcaMcpServersOf(await readFile(this.filePath, 'utf8'))
    } catch {
      return []
    }
  }

  save(input: unknown): Promise<OrcaMcpServerSaveResult> {
    return this.serial(async () => {
      const saved = await this.list()
      const resolved = resolveOrcaMcpServerInput(input, saved)
      if (!resolved.ok) {
        return resolved
      }
      const server = { id: resolved.id ?? randomUUID(), ...resolved.server }
      const next = resolved.id
        ? saved.map((one) => (one.id === server.id ? server : one))
        : [...saved, server]
      await this.write(next)
      return { ok: true as const, server }
    })
  }

  remove(id: string): Promise<boolean> {
    return this.serial(async () => {
      const saved = await this.list()
      const next = saved.filter((one) => one.id !== id)
      if (next.length === saved.length) {
        return false
      }
      await this.write(next)
      return true
    })
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work)
    this.queue = run.catch(() => undefined)
    return run
  }

  private async write(servers: OrcaMcpServer[]): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    const temp = `${this.filePath}.${randomUUID()}.tmp`
    await writeFile(temp, `${JSON.stringify({ servers }, null, 2)}\n`, { mode: 0o600 })
    await rename(temp, this.filePath)
    await chmod(this.filePath, 0o600)
  }
}

let store: OrcaMcpServersStore | null = null

/** This Orca's store, under its own userData. */
export const orcaMcpServersStore = (): OrcaMcpServersStore =>
  (store ??= new OrcaMcpServersStore(join(app.getPath('userData'), 'mcp-servers.json')))

/** The saved servers, or none when the store cannot be read: a launch must never fail on it. */
export async function listOrcaMcpServers(): Promise<OrcaMcpServer[]> {
  try {
    return await orcaMcpServersStore().list()
  } catch {
    return []
  }
}

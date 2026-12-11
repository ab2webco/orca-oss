import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { OrcaMcpServersStore } from './orca-mcp-servers-store'

const input = (name: string) => ({
  name,
  transport: 'http' as const,
  command: '',
  args: [],
  url: 'https://mcp.example.com/mcp',
  env: {},
  headers: { Authorization: 'Bearer secret-token-1234' }
})

let dir = ''
afterEach(() => rm(dir, { recursive: true, force: true }))

describe('OrcaMcpServersStore', () => {
  it('saves, edits and removes servers in a 0600 file, and two quick saves both land', async () => {
    dir = await mkdtemp(join(tmpdir(), 'orca-mcp-'))
    const file = join(dir, 'mcp-servers.json')
    const store = new OrcaMcpServersStore(file)
    const [a, b] = await Promise.all([store.save(input('a')), store.save(input('b'))])
    expect(a.ok && b.ok).toBe(true)
    expect((await store.list()).map((one) => one.name)).toEqual(['a', 'b'])
    if (process.platform !== 'win32') {
      expect((await stat(file)).mode & 0o777).toBe(0o600)
    }
    const id = a.ok ? a.server.id : ''
    expect(await store.save({ ...input('a2'), id })).toMatchObject({ ok: true, server: { id } })
    expect(await store.remove(id)).toBe(true)
    expect(await store.remove(id)).toBe(false)
    expect(
      JSON.parse(await readFile(file, 'utf8')).servers.map((one: { name: string }) => one.name)
    ).toEqual(['b'])
  })

  it('reads a missing file as no servers', async () => {
    dir = await mkdtemp(join(tmpdir(), 'orca-mcp-'))
    expect(await new OrcaMcpServersStore(join(dir, 'none.json')).list()).toEqual([])
  })
})

import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { memberClaudeConfigOf, writeMemberMcpGrantFile } from './member-mcp-grant-file'

describe('writeMemberMcpGrantFile', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'orca-member-mcp-grant-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  const write = async (path: string, value: unknown): Promise<void> => {
    await mkdir(join(path, '..'), { recursive: true })
    await writeFile(path, JSON.stringify(value))
  }

  async function vaultWithEverySource(): Promise<{
    configDir: string
    repo: string
  }> {
    const configDir = join(root, 'vault')
    const plugin = join(root, 'plugins', 'sonar')
    const repo = join(root, 'repo')
    await write(join(configDir, '.claude.json'), {
      mcpServers: {
        tambora: { command: 'uvx', env: { TOKEN: 'secret' } },
        plane: { command: 'old' }
      }
    })
    await write(join(configDir, 'settings.json'), {
      enabledPlugins: { 'sonar@orca': true }
    })
    await write(join(configDir, 'plugins', 'installed_plugins.json'), {
      plugins: { 'sonar@orca': [{ scope: 'user', installPath: plugin }] }
    })
    await write(join(plugin, '.mcp.json'), {
      sonar: {
        command: '${CLAUDE_PLUGIN_ROOT}/bin/sonar',
        args: ['${CLAUDE_PLUGIN_ROOT}/x']
      }
    })
    await write(join(repo, '.mcp.json'), {
      mcpServers: {
        plane: { command: 'plane-mcp' },
        paused: { command: 'x', disabled: true }
      }
    })
    return { configDir, repo }
  }

  it("lets a grant name one of Orca's own servers, while the account's own server wins a name clash (ORCA-1698)", async () => {
    const { configDir, repo } = await vaultWithEverySource()
    const orca = (name: string, command: string) => ({
      id: name,
      name,
      transport: 'stdio' as const,
      command,
      args: [],
      url: '',
      env: { KEY: 'v' },
      headers: {}
    })

    const file = await writeMemberMcpGrantFile({
      dir: join(root, 'grants'),
      config: { configDir, configFile: join(configDir, '.claude.json') },
      repoPath: repo,
      grant: ['mine', 'tambora'],
      orcaServers: [orca('mine', 'my-mcp'), orca('tambora', 'shadowed')]
    })

    expect(JSON.parse(await readFile(file, 'utf8')).mcpServers).toEqual({
      mine: { command: 'my-mcp', args: [], env: { KEY: 'v' } },
      tambora: { command: 'uvx', env: { TOKEN: 'secret' } }
    })
  })

  it('writes only the granted servers, private to this user, with plugin paths resolved', async () => {
    const { configDir, repo } = await vaultWithEverySource()
    const dir = join(root, 'userData', 'grants')

    const file = await writeMemberMcpGrantFile({
      dir,
      config: { configDir, configFile: join(configDir, '.claude.json') },
      repoPath: repo,
      grant: ['SONAR', 'plane']
    })

    expect(file.startsWith(dir)).toBe(true)
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      mcpServers: {
        sonar: {
          command: `${join(root, 'plugins', 'sonar')}/bin/sonar`,
          args: [`${join(root, 'plugins', 'sonar')}/x`]
        },
        // Why: the repo's .mcp.json outranks the user scope, as in Claude.
        plane: { command: 'plane-mcp' }
      }
    })
    if (process.platform !== 'win32') {
      expect((await stat(file)).mode & 0o777).toBe(0o600)
      expect((await stat(dir)).mode & 0o777).toBe(0o700)
    }
  })

  it('writes an empty server list for a grant of none, and the same file for the same grant', async () => {
    const { configDir, repo } = await vaultWithEverySource()
    const args = {
      dir: join(root, 'grants'),
      config: { configDir, configFile: join(configDir, '.claude.json') },
      repoPath: repo
    }

    const none = await writeMemberMcpGrantFile({ ...args, grant: [] })
    const first = await writeMemberMcpGrantFile({
      ...args,
      grant: ['plane', 'tambora']
    })
    const again = await writeMemberMcpGrantFile({
      ...args,
      grant: ['tambora', 'plane']
    })

    expect(JSON.parse(await readFile(none, 'utf8'))).toEqual({
      mcpServers: {}
    })
    expect(again).toBe(first)
    expect(none).not.toBe(first)
  })

  it('refuses a name the config lacks, a disabled repo server included, and writes nothing', async () => {
    const { configDir, repo } = await vaultWithEverySource()
    const dir = join(root, 'grants')

    await expect(
      writeMemberMcpGrantFile({
        dir,
        config: { configDir, configFile: join(configDir, '.claude.json') },
        repoPath: repo,
        grant: ['plane', 'paused', 'jira']
      })
    ).rejects.toThrow(
      "MCP grant names paused, jira, which this member's Claude config does not have."
    )
    await expect(stat(dir)).rejects.toThrow()
  })
})

describe('memberClaudeConfigOf', () => {
  it("reads a pinned account's vault, or this process's own login without one", () => {
    const vaults: Record<string, string> = { acct_ana: '/vaults/ana' }
    const vaultOf = (id: string) => vaults[id] ?? null

    expect(memberClaudeConfigOf('acct_ana', vaultOf)).toEqual({
      configDir: '/vaults/ana',
      configFile: join('/vaults/ana', '.claude.json')
    })
    expect(memberClaudeConfigOf('acct_gone', vaultOf)).toBeNull()
    expect(
      memberClaudeConfigOf(null, vaultOf, {
        CLAUDE_CONFIG_DIR: '/own'
      } as NodeJS.ProcessEnv)
    ).toMatchObject({ configDir: '/own' })
  })
})

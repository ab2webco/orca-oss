import { createHash } from 'node:crypto'
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { grantedMcpServersOf } from '../../shared/orchestrator-game-member-mcp-grant'
import type { OrcaMcpServer } from '../../shared/orca-mcp-servers'
import { claudeOrcaMcpServerDefinitionsOf } from '../../shared/orca-mcp-servers-launch'
import { claudeConfigFilePathOf } from './claude-folder-trust'
import { readClaudeMemberMcpDefinitions } from './member-mcp-inventory'

export type MemberClaudeConfig = { configDir: string; configFile: string }

/** The Claude config a member on this account reads: its vault, or this process's own login. */
export function memberClaudeConfigOf(
  accountId: string | null | undefined,
  vaultOf: (accountId: string) => string | null,
  env: NodeJS.ProcessEnv = process.env
): MemberClaudeConfig | null {
  if (!accountId) {
    return {
      configDir: env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude'),
      configFile: claudeConfigFilePathOf(env)
    }
  }
  const vault = vaultOf(accountId)
  return vault === null ? null : { configDir: vault, configFile: join(vault, '.claude.json') }
}

/**
 * Writes the granted servers' definitions where only this user can read them, outside the worktree
 * since their env can hold tokens, and returns the file. Throws when the account lacks one.
 */
export async function writeMemberMcpGrantFile(args: {
  dir: string
  config: MemberClaudeConfig | null
  repoPath: string | null
  grant: readonly string[]
  /** Orca's own servers ("Yours"), which a grant may name too; the account's own win a name clash. */
  orcaServers?: readonly OrcaMcpServer[]
}): Promise<string> {
  if (args.config === null) {
    throw new Error("This member's account keeps its Claude config where Orca cannot read it.")
  }
  const read = await readClaudeMemberMcpDefinitions({
    ...args.config,
    repoPath: args.repoPath
  })
  const { servers, missing } = grantedMcpServersOf(args.grant, {
    ...claudeOrcaMcpServerDefinitionsOf(args.orcaServers ?? []),
    ...read.servers
  })
  if (missing.length > 0) {
    throw new Error(
      `MCP grant names ${missing.join(', ')}, which this member's Claude config does not have.`
    )
  }
  // Why a stable name: a relaunch with the same grant rewrites its file instead of adding one.
  const key = createHash('sha256')
    .update(JSON.stringify([args.config.configDir, args.repoPath, [...args.grant].sort()]))
    .digest('hex')
    .slice(0, 24)
  const path = join(args.dir, `${key}.json`)
  await mkdir(args.dir, { recursive: true, mode: 0o700 })
  await writeFile(path, JSON.stringify({ mcpServers: servers }, null, 2), {
    mode: 0o600
  })
  // Why: the mode above applies only when the file is created.
  await chmod(path, 0o600)
  return path
}

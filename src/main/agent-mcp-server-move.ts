import { randomUUID } from 'node:crypto'
import { copyFile, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { McpAgent } from '../shared/agent-mcp-servers'
import { agentMcpConfigWithout, agentMcpServerDefinitionOf } from '../shared/agent-mcp-server-move'
import type { OrcaMcpServer, OrcaMcpServerSaveResult } from '../shared/orca-mcp-servers'
import { claudeConfigFilePathOf } from './claude-accounts/claude-folder-trust'
import { getSshFilesystemProvider } from './providers/ssh-filesystem-dispatch'
import { readRemoteTextFile, resolveRemoteHome } from './remote-agent-trust-presets'

export type AgentMcpMoveResult = {
  moved: string[]
  refused: { name: string; reason: string }[]
  /** The copy of the agent's config taken before Orca changed it, null when nothing changed. */
  backup: string | null
}

/** The agent's config file where the move runs: read, copy and atomic write. */
export type AgentConfigFile = {
  path: string
  read: () => Promise<string>
  copy: (to: string) => Promise<void>
  writeAtomic: (content: string) => Promise<void>
}

type Store = {
  list: () => Promise<OrcaMcpServer[]>
  save: (input: unknown) => Promise<OrcaMcpServerSaveResult>
}

// Why a stamp to the second, local time: the owner finds the backup by when they pressed Move.
const stampOf = (now: Date): string => {
  const two = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
}

/**
 * Moves servers from an agent's own config into Orca's: each is saved to Orca first, then the
 * config is backed up next to itself and rewritten without the saved ones. Why that order: a
 * failed write leaves a server in both places, never in neither.
 */
export async function moveAgentMcpServers(args: {
  agent: McpAgent
  names: readonly string[]
  file: AgentConfigFile
  store: Store
  now?: Date
}): Promise<AgentMcpMoveResult> {
  const result: AgentMcpMoveResult = { moved: [], refused: [], backup: null }
  const content = await args.file.read()
  const taken = new Set((await args.store.list()).map((one) => one.name))
  for (const name of new Set(args.names)) {
    const definition = agentMcpServerDefinitionOf(args.agent, content, name)
    if (!definition.ok) {
      result.refused.push({ name, reason: definition.reason })
      continue
    }
    if (taken.has(name)) {
      result.refused.push({ name, reason: 'Yours already has a server with this name' })
      continue
    }
    const saved = await args.store.save(definition.server)
    if (saved.ok) {
      result.moved.push(name)
    } else {
      result.refused.push({ name, reason: saved.error })
    }
  }
  if (result.moved.length === 0) {
    return result
  }
  const backup = `${args.file.path}.orca-backup-${stampOf(args.now ?? new Date())}`
  await args.file.copy(backup)
  result.backup = backup
  // Why read again: the agent may have rewritten its config while Orca saved the servers.
  const fresh = await args.file.read()
  await args.file.writeAtomic(agentMcpConfigWithout(args.agent, fresh, result.moved))
  return result
}

const localFile = (path: string): AgentConfigFile => ({
  path,
  read: () => readFile(path, 'utf8'),
  copy: (to) => copyFile(path, to),
  writeAtomic: async (content) => {
    const temp = `${path}.${randomUUID()}.tmp`
    await writeFile(temp, content, { mode: 0o600 })
    await rename(temp, path)
  }
})

/** The agent's config file on this machine, or on the SSH host when a connection is named. */
export async function agentConfigFileOf(
  agent: McpAgent,
  connectionId: string | null
): Promise<AgentConfigFile> {
  if (!connectionId) {
    const codexHome = process.env.CODEX_HOME?.trim() || join(homedir(), '.codex')
    return localFile(
      agent === 'claude' ? claudeConfigFilePathOf(process.env) : join(codexHome, 'config.toml')
    )
  }
  const home = await resolveRemoteHome(connectionId)
  const fs = getSshFilesystemProvider(connectionId)
  if (!home || !fs) {
    throw new Error('the SSH host is not connected')
  }
  const path = agent === 'claude' ? `${home}/.claude.json` : `${home}/.codex/config.toml`
  return {
    path,
    read: () => readRemoteTextFile(fs, path),
    copy: (to) => fs.copy(path, to),
    writeAtomic: async (content) => {
      const temp = `${path}.${randomUUID()}.tmp`
      await fs.writeFile(temp, content)
      await fs.rename(temp, path)
    }
  }
}

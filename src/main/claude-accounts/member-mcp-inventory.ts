import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { inspectMcpConfigContent, MCP_CONFIG_CANDIDATES } from '../../shared/mcp-config'
import { parseEnabledPluginInstalls } from '../../shared/global-config-sync'

// Why only .mcp.json: Claude reads no other repo file for servers; .cursor/mcp.json is Cursor's.
const PROJECT_SCOPE = MCP_CONFIG_CANDIDATES.find((one) => one.relativePath === '.mcp.json')!

const PLUGIN_ROOT_VARIABLE = '${CLAUDE_PLUGIN_ROOT}'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const readText = (path: string): Promise<string | null> => readFile(path, 'utf8').catch(() => null)

const parseJson = (text: string | null): unknown => {
  try {
    return text === null ? null : JSON.parse(text)
  } catch {
    return null
  }
}

const readJson = async (path: string): Promise<unknown> => parseJson(await readText(path))

const serversOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})

// Why both shapes: a plugin's .mcp.json may wrap its servers in `mcpServers` or list them bare.
async function pluginServers(installPath: string): Promise<Record<string, unknown>> {
  const parsed = await readJson(join(installPath, '.mcp.json'))
  const fromMcpJson = isRecord(parsed) && isRecord(parsed.mcpServers) ? parsed.mcpServers : parsed
  const manifest = await readJson(join(installPath, '.claude-plugin', 'plugin.json'))
  const servers = {
    ...serversOf(fromMcpJson),
    ...serversOf(isRecord(manifest) ? manifest.mcpServers : null)
  }
  // Why: a server copied out of its plugin no longer runs where Claude would expand this for it.
  const root = JSON.stringify(installPath).slice(1, -1)
  return JSON.parse(JSON.stringify(servers).replaceAll(PLUGIN_ROOT_VARIABLE, root))
}

type MemberMcpSources = { configFile: string; configDir: string; repoPath: string | null }

/**
 * The MCP servers a Claude started with this config would load, each with its definition: enabled
 * user plugins, user scope in its `.claude.json`, then the repo's own `.mcp.json`, the later winning.
 */
export async function readClaudeMemberMcpDefinitions(
  args: MemberMcpSources
): Promise<{ servers: Record<string, unknown>; connectors: string[] }> {
  const config = await readJson(args.configFile)
  const everConnected = isRecord(config) ? config.claudeAiMcpEverConnected : null
  const connectors = Array.isArray(everConnected)
    ? everConnected.filter((one): one is string => typeof one === 'string')
    : []
  const servers: Record<string, unknown> = {}
  const installs = parseEnabledPluginInstalls(
    await readText(join(args.configDir, 'plugins', 'installed_plugins.json')),
    [await readText(join(args.configDir, 'settings.json'))]
  )
  for (const install of installs) {
    Object.assign(servers, await pluginServers(install.installPath))
  }
  Object.assign(servers, serversOf(isRecord(config) ? config.mcpServers : null))
  if (args.repoPath !== null) {
    const text = await readText(join(args.repoPath, PROJECT_SCOPE.relativePath))
    const parsed = parseJson(text)
    const project = serversOf(isRecord(parsed) ? parsed.mcpServers : null)
    for (const one of inspectMcpConfigContent(PROJECT_SCOPE, text).servers) {
      if (one.status === 'enabled' && Object.hasOwn(project, one.name)) {
        servers[one.name] = project[one.name]
      }
    }
  }
  return { servers, connectors: [...new Set(connectors)].sort() }
}

/** The names of what {@link readClaudeMemberMcpDefinitions} reads, for the launch check. */
export async function readClaudeMemberMcpInventory(
  args: MemberMcpSources
): Promise<{ servers: string[]; connectors: string[] }> {
  const read = await readClaudeMemberMcpDefinitions(args)
  return { servers: Object.keys(read.servers).sort(), connectors: read.connectors }
}

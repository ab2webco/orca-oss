/** An MCP server Orca keeps itself ("Yours"), applied to new agent sessions. */
export type OrcaMcpServer = {
  id: string
  name: string
  transport: 'stdio' | 'http'
  command: string
  args: string[]
  url: string
  env: Record<string, string>
  headers: Record<string, string>
}

/** What a client sends to add (no id) or edit (an id) a server; masked values keep the saved secret. */
export type OrcaMcpServerInput = Omit<OrcaMcpServer, 'id'> & { id?: string }

export type OrcaMcpServerSaveResult =
  | { ok: true; server: OrcaMcpServer }
  | { ok: false; error: string }

const MASK = '••••••'
const NAME = /^[A-Za-z0-9_-]{1,64}$/

/** A secret as a client may see it: the mask, plus its last four characters when it is long enough to spare them. */
export const maskSecret = (value: string): string =>
  value.length > 12 ? `${MASK}${value.slice(-4)}` : MASK

const maskRecord = (values: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, maskSecret(value)]))

/** The server with every env and header value masked: what leaves the main process. */
export const maskOrcaMcpServer = (server: OrcaMcpServer): OrcaMcpServer => ({
  ...server,
  env: maskRecord(server.env),
  headers: maskRecord(server.headers)
})

// Why: an edit form sends back the masked values it was shown; those mean "unchanged".
const unmaskRecord = (
  incoming: Record<string, string>,
  saved: Record<string, string> | undefined
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(incoming).map(([key, value]) => {
      const kept = saved?.[key]
      return [key, kept !== undefined && value === maskSecret(kept) ? kept : value]
    })
  )

const stringRecordOf = (value: unknown): Record<string, string> | null => {
  if (value === undefined) {
    return {}
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  const entries = Object.entries(value)
  return entries.every(([key, one]) => key.trim() !== '' && typeof one === 'string')
    ? (Object.fromEntries(entries) as Record<string, string>)
    : null
}

/** Checks an input against the saved list and resolves its masked secrets; the caller assigns a new id. */
export const resolveOrcaMcpServerInput = (
  input: unknown,
  saved: readonly OrcaMcpServer[]
):
  | { ok: true; server: Omit<OrcaMcpServer, 'id'>; id: string | null }
  | { ok: false; error: string } => {
  if (typeof input !== 'object' || input === null) {
    return { ok: false, error: 'invalid server' }
  }
  const raw = input as Record<string, unknown>
  const id = typeof raw.id === 'string' && raw.id !== '' ? raw.id : null
  const previous = id === null ? undefined : saved.find((one) => one.id === id)
  if (id !== null && !previous) {
    return { ok: false, error: 'server not found' }
  }
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (!NAME.test(name)) {
    return { ok: false, error: 'name must be letters, digits, - or _' }
  }
  if (saved.some((one) => one.name === name && one.id !== id)) {
    return { ok: false, error: 'a server with this name already exists' }
  }
  const env = stringRecordOf(raw.env)
  const headers = stringRecordOf(raw.headers)
  const args = Array.isArray(raw.args) && raw.args.every((one) => typeof one === 'string')
  if (!env || !headers || (raw.args !== undefined && !args)) {
    return { ok: false, error: 'invalid server' }
  }
  const command = typeof raw.command === 'string' ? raw.command.trim() : ''
  const url = typeof raw.url === 'string' ? raw.url.trim() : ''
  const transport = raw.transport === 'http' ? 'http' : raw.transport === 'stdio' ? 'stdio' : null
  if (transport === 'stdio' && command === '') {
    return { ok: false, error: 'a command is required' }
  }
  if (transport === 'http' && !/^https?:\/\/[^\s]+$/i.test(url)) {
    return { ok: false, error: 'a http or https URL is required' }
  }
  if (transport === null) {
    return { ok: false, error: 'invalid server' }
  }
  return {
    ok: true,
    id,
    server: {
      name,
      transport,
      command: transport === 'stdio' ? command : '',
      args: transport === 'stdio' && args ? (raw.args as string[]) : [],
      url: transport === 'http' ? url : '',
      env: transport === 'stdio' ? unmaskRecord(env, previous?.env) : {},
      headers: transport === 'http' ? unmaskRecord(headers, previous?.headers) : {}
    }
  }
}

/** The saved servers in a file's content; damaged entries are dropped, a damaged file reads as none. */
export const orcaMcpServersOf = (content: string): OrcaMcpServer[] => {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    return []
  }
  const list = (parsed as { servers?: unknown } | null)?.servers
  if (!Array.isArray(list)) {
    return []
  }
  const servers: OrcaMcpServer[] = []
  for (const one of list) {
    const id = (one as { id?: unknown } | null)?.id
    const resolved = resolveOrcaMcpServerInput({ ...one, id: undefined }, servers)
    if (typeof id === 'string' && id !== '' && resolved.ok) {
      servers.push({ id, ...resolved.server })
    }
  }
  return servers
}

import type { OrcaMcpServer, OrcaMcpServerInput } from '../../../../shared/orca-mcp-servers'

export type OrcaMcpServerDraft = {
  id?: string
  name: string
  transport: 'stdio' | 'http'
  command: string
  args: string
  url: string
  env: string
  headers: string
}

export const EMPTY_ORCA_MCP_SERVER_DRAFT: OrcaMcpServerDraft = {
  name: '',
  transport: 'stdio',
  command: '',
  args: '',
  url: '',
  env: '',
  headers: ''
}

const linesOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')

// Why split at the first separator: a token or URL value may hold the separator itself.
const recordOf = (text: string, separator: '=' | ':'): Record<string, string> => {
  const entries: [string, string][] = []
  for (const line of linesOf(text)) {
    const at = line.indexOf(separator)
    if (at > 0) {
      entries.push([line.slice(0, at).trim(), line.slice(at + 1).trim()])
    }
  }
  return Object.fromEntries(entries)
}

const textOf = (values: Record<string, string>, separator: '=' | ': '): string =>
  Object.entries(values)
    .map(([key, value]) => `${key}${separator}${value}`)
    .join('\n')

/** One argument per line, so an argument with spaces needs no quoting. */
export const orcaMcpServerInputOf = (draft: OrcaMcpServerDraft): OrcaMcpServerInput => ({
  ...(draft.id ? { id: draft.id } : {}),
  name: draft.name,
  transport: draft.transport,
  command: draft.command,
  args: linesOf(draft.args),
  url: draft.url,
  env: recordOf(draft.env, '='),
  headers: recordOf(draft.headers, ':')
})

/** The edit form's start: values arrive masked and go back masked, which the store reads as unchanged. */
export const orcaMcpServerDraftOf = (server: OrcaMcpServer): OrcaMcpServerDraft => ({
  id: server.id,
  name: server.name,
  transport: server.transport,
  command: server.command,
  args: server.args.join('\n'),
  url: server.url,
  env: textOf(server.env, '='),
  headers: textOf(server.headers, ': ')
})

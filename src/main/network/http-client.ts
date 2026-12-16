// Ours at upstream's path: Electron's net.fetch follows the session's proxy and TLS state, as
// upstream's desktop client does; this build has no headless host and no per-request proxy.

import { net } from 'electron'

export type MainHttpClient = {
  fetch(url: string, init?: RequestInit): Promise<Response>
}

const client: MainHttpClient = { fetch: (url, init) => net.fetch(url, init) }

/** Callers must consume or cancel response bodies: an unread body holds its connection. */
export function getMainHttpClient(): MainHttpClient {
  return client
}

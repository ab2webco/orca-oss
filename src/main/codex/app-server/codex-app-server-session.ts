// Ours at upstream's path (ORCA-1728): the verbatim Codex files read only these errors from it;
// upstream's one-shot session runs on @orca/process-host, which this repo does not carry.

/** Upstream's one-shot RPC shape, as the verbatim skills listing types its connection. */
export type CodexAppServerRpc = {
  signal?: AbortSignal
  request: (
    method: string,
    params?: Record<string, unknown>,
    options?: { timeoutMs?: number | null }
  ) => Promise<unknown>
  notify: (method: string, params?: Record<string, unknown>) => void
}

export {
  CodexAppServerUnsupportedError,
  CodexAppServerTimeoutError,
  isCodexAppServerUnsupportedError,
  isCodexMethodNotFoundError
} from './codex-app-server-request-error'

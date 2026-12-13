// Ours at upstream's path (ORCA-1728): upstream's shape without the daemon relay and process-close
// proof, which our directly spawned app-server does not have.

export type CodexAppServerServerRequest = {
  id: number | string
  method: string
  params: unknown
}

export type CodexAppServerExit = {
  expected: boolean
  endedBy?: 'protocol' | 'stdin'
  code?: number | null
  signal?: NodeJS.Signals | null
}

export type CodexAppServerConnectionHandlers = {
  onNotification?: (method: string, params: unknown) => void
  onServerRequest?: (request: CodexAppServerServerRequest) => void
  onUnhandledFrame?: (kind: string, payload: unknown) => void
  /** Root exit, reported once; expected if close began. */
  onExit?: (error: Error, exit?: CodexAppServerExit) => void
  /** No later request can run. */
  onClose?: (error: Error) => void
  /** Awaited once the child has a pid and before the handshake; a rejection reaps the child. */
  onSpawned?: (pid: number) => Promise<void>
}

export type CodexAppServerConnection = {
  readonly pid: number | undefined
  readonly closed: boolean
  request: (
    method: string,
    params?: Record<string, unknown>,
    /** `timeoutMs` null: no deadline; the caller bounds the wait. */
    options?: { timeoutMs?: number | null; onReply?: (result?: unknown) => void }
  ) => Promise<unknown>
  notify: (method: string, params?: Record<string, unknown>) => void
  /** False when the reply was not handed to the child: it is gone or its input is closed. */
  respond: (id: number | string, result: unknown) => boolean
  respondWithError: (id: number | string, code: number, message: string) => void
  /** Resolves true once the child exited. */
  close: () => Promise<boolean>
}

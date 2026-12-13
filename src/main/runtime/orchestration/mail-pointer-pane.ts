/**
 * The pane a mail pointer is typed into: a pane the window mounted (a leaf), or a member's pane
 * only the runtime owns, which the window never mounted (ORCA-1704).
 */
export type MailPointerPane = {
  /** Re-resolves the same pane after an await or a timer. */
  key: { kind: 'leaf'; tabId: string; leafId: string } | { kind: 'pty'; ptyId: string }
  handle: string
  paneKey: string
  ptyId: string | null
  writable: boolean
  /** Only a live idle observation authorizes typing the pointer and Enter. */
  liveIdle: boolean
  titles: readonly (string | null | undefined)[]
}

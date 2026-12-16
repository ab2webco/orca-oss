/** Claude Code's first-run dialogs (2.1.345, 2.1.348): asked once, before the first prompt. */
type ClaudeTuiDialogKind =
  | 'trustDialog'
  | 'mcpjsonDialog'
  | 'importsDialog'
  | 'bypassDialog'
  | 'apiKeyDialog'
  | 'themeDialog'

/** Plus Codex's "Hooks need review" (0.177), asked at start for a new or changed hook (ORCA-1734). */
export type ChatTuiDialogKind = ClaudeTuiDialogKind | 'codexHooksDialog'

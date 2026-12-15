// Ours at upstream's path (ORCA-1728): only the capture's shape the verbatim journal items call.
// Our Codex chat runs no MCP Apps, so it never passes one and Codex's tool rows stay plain.
import type { CodexThreadItem } from '../items/codex-thread-item-identity'

export type CodexMcpAppCapture = {
  observe(
    threadId: string,
    turnId: string | null,
    item: CodexThreadItem,
    attach: (mcpApp: never) => void
  ): void
}

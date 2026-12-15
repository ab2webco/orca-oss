// ORCA-1731 stand-in: Add an MCP server's site picker needs only the preset type; our build has no bot
// Add-by-URL step with its own sign-in.
import type React from 'react'
import type { BotMcpAppUrlVariable } from '../../../../../shared/bots/bot-mcp-apps'

/** An MCP app the catalog lists: added by its URL under its own name, no editor. */
export type BotMcpAppPreset = {
  name: string
  title: string
  line: string
  url: string
  variable?: BotMcpAppUrlVariable
  logo: React.ReactNode
}

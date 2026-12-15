// ORCA-1731 stand-in for upstream's Custom server step: the same tool editor in Settings' words, saved
// to Orca's own store. One field takes a URL, a start command or a pasted config; a paste that names
// several servers lists them to add together. With `saved` it edits that server instead.
import React, { useState } from 'react'
import { DialogTitle } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { BotToolEditor } from '@/components/bots/BotToolEditor'
import { isMacUserAgent, isWindowsUserAgent } from '@/app-shell/platform/user-agent-platform'
import type { BotToolInput, BotToolServer } from '../../../../../shared/bot-tools'
import { parseMcpServersPaste } from '../../../../../shared/bot-tool-paste'
import type { OrcaMcpServer } from '../../../../../shared/orca-mcp-servers'
import { useMountedRef } from '@/hooks/useMountedRef'
import {
  orcaMcpServerDetails,
  orcaMcpServerInputOfTool,
  saveOrcaMcpServer
} from './orca-mcp-server-views'

const NO_PREFIXES: Readonly<Record<string, string>> = {}

// Why this computer's platform: Orca's list is one for every host, kept and parsed here.
const platform: NodeJS.Platform = isWindowsUserAgent()
  ? 'win32'
  : isMacUserAgent()
    ? 'darwin'
    : 'linux'

export function McpCustomServerStep({
  servers,
  initial,
  saved,
  onAdded,
  onPartlySaved,
  headerPrefixes = NO_PREFIXES,
  onCancel
}: {
  servers: readonly OrcaMcpServer[]
  initial?: BotToolServer
  /** The server to edit; a new one without it. */
  saved?: OrcaMcpServer
  /** Header values a catalog app puts before the token (GitHub's `Bearer `), added when it's left out. */
  headerPrefixes?: Readonly<Record<string, string>>
  /** The servers saved: one, or every one a paste named; only while the dialog shows. */
  onAdded: (servers: OrcaMcpServer[]) => void
  /** A paste that stopped on an error after saving some: the list must read the store again. */
  onPartlySaved?: () => void
  onCancel: () => void
}): React.JSX.Element {
  const t = useTranslate()
  // A save that answers after the dialog closed leaves it closed.
  const mounted = useMountedRef()
  // Why: a paste whose third add fails keeps the first two; a retry must not add them again.
  const [savedNames, setSavedNames] = useState<readonly string[]>([])
  const done = (added: OrcaMcpServer[]): void => {
    if (mounted.current) {
      onAdded(added)
    }
  }
  const withPrefixes = (config: BotToolInput): BotToolInput =>
    'url' in config
      ? {
          ...config,
          headers: config.headers.map((row) => {
            const prefix = headerPrefixes[row.key]
            // Only the catalog app's own address, and only a bare token: a value that already
            // names a scheme ("bearer …", "token …") stays as typed.
            if (
              prefix &&
              initial &&
              'url' in initial &&
              config.url === initial.url &&
              'value' in row &&
              row.value !== undefined
            ) {
              const trimmed = row.value.trim()
              return /^\S+$/.test(trimmed)
                ? { ...row, value: `${prefix}${trimmed}` }
                : { ...row, value: trimmed }
            }
            return row
          })
        }
      : config
  const add = (config: BotToolInput): Promise<OrcaMcpServer> =>
    saveOrcaMcpServer(orcaMcpServerInputOfTool(withPrefixes(config), saved))
  return (
    <div className="scrollbar-sleek min-h-0 space-y-4 overflow-y-auto p-6">
      <DialogTitle>
        {saved
          ? t('settings.mcpServers.edit.title', 'Edit {{name}}', { name: saved.name })
          : t('settings.mcpServers.custom.title', 'Custom server')}
      </DialogTitle>
      <BotToolEditor
        context={{ platform }}
        host={null}
        initial={initial}
        saved={saved ? orcaMcpServerDetails(saved) : undefined}
        taken={
          new Set([
            ...servers.filter((one) => one.id !== saved?.id).map((server) => server.name),
            ...savedNames
          ])
        }
        words={{
          sourceLabel: t(
            'settings.mcpServers.custom.sourceLabel',
            'Server URL, start command or config'
          ),
          sourceHint: t(
            'settings.mcpServers.custom.sourceHint',
            'Paste a server URL, start command or config, or enter the details yourself.'
          ),
          nameTaken: (name) =>
            t(
              'settings.mcpServers.custom.nameTaken',
              'A server named {{name}} already exists. Choose another name.',
              { name }
            )
        }}
        parsePaste={(text) => parseMcpServersPaste(text, platform, t)}
        onCancel={onCancel}
        onSave={async (config) => done([await add(config)])}
        onSaveMany={async (configs) => {
          const added: OrcaMcpServer[] = []
          // One at a time: each save rewrites the store's one list.
          try {
            for (const config of configs) {
              const server = await add(config)
              added.push(server)
              setSavedNames((names) => [...names, server.name])
            }
          } catch (error) {
            if (added.length > 0 && mounted.current) {
              onPartlySaved?.()
            }
            throw error
          }
          done(added)
        }}
      />
    </div>
  )
}

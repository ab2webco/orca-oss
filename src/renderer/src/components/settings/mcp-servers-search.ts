import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from './settings-search-keywords'

export const getMcpServersSearchEntries = createLocalizedCatalog(() => [
  {
    title: translate('auto.components.settings.mcpServers.inYourAgents', 'In your agents'),
    description: translate(
      'auto.components.settings.mcpServers.searchDescription',
      'MCP servers found in the config of Claude and Codex, on this computer or an SSH host.'
    ),
    keywords: [
      ...translateSearchKeyword('auto.components.settings.mcpServers.keywordMcp', 'mcp'),
      ...translateSearchKeyword('auto.components.settings.mcpServers.keywordServers', 'servers'),
      ...translateSearchKeyword('auto.components.settings.mcpServers.keywordTools', 'tools'),
      ...translateSearchKeyword('auto.components.settings.mcpServers.keywordClaude', 'claude'),
      ...translateSearchKeyword('auto.components.settings.mcpServers.keywordCodex', 'codex')
    ]
  }
])

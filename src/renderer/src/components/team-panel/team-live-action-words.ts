import { translate } from '@/i18n/i18n'
import type { TeamLiveAction } from '../../../../shared/team-panel-model-types'
import { toolDisplayWords } from '../../../../shared/tool-display-words'

function fileName(detail: string | null): string | null {
  const name = detail?.trim().split(/[\\/]/).pop()
  return name && !/\s/.test(name) ? name : null
}

/** What a tool does, in words; never the command or arguments it ran (owner report, ORCA-1652). */
export function teamActionWords(action: TeamLiveAction | null): string | null {
  if (!action) {
    return null
  }
  switch (action.kind) {
    case 'link':
      return `${action.name} · ${action.id}`
    case 'question':
      // Why null: the question itself lives in Needs you, once.
      return null
    case 'tool':
      break
  }
  const file = fileName(action.detail)
  switch (action.tool) {
    case 'Bash':
      return translate('teamPanel.status.command', 'Running a command')
    case 'Read':
      return file
        ? translate('teamPanel.status.readingFile', 'Reading {{file}}', { file })
        : translate('teamPanel.status.reading', 'Reading files')
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit':
      return file
        ? translate('teamPanel.status.editingFile', 'Editing {{file}}', { file })
        : translate('teamPanel.status.editing', 'Editing files')
    case 'Grep':
    case 'Glob':
      return translate('teamPanel.status.searching', 'Searching the code')
    case 'WebFetch':
    case 'WebSearch':
      return translate('teamPanel.status.web', 'Reading the web')
    case 'Task':
    case 'Agent':
      return translate('teamPanel.status.delegating', 'Delegating to a subagent')
    default:
      return toolDisplayWords(action.tool)
  }
}

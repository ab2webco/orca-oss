import { translate } from '@/i18n/i18n'
import type { TeamLiveAction } from '../../../../shared/team-panel-model-types'
import { toolDisplayWords } from '../../../../shared/tool-display-words'
import { TEAM_EDIT_TOOLS, TEAM_SHELL_TOOLS } from '../../../../shared/team-flow-phase'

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
  }
  return teamOtherAgentToolWords(action.tool, file) ?? toolDisplayWords(action.tool)
}

/**
 * Another agent's edit or shell tool in words, null for any other tool. Why every agent's names:
 * Codex edits with apply_patch, which read "Apply patch" in Spanish (ORCA-1783).
 */
export function teamOtherAgentToolWords(tool: string, file: string | null = null): string | null {
  if (TEAM_EDIT_TOOLS.has(tool)) {
    return file
      ? translate('teamPanel.status.editingFile', 'Editing {{file}}', { file })
      : translate('teamPanel.status.editing', 'Editing files')
  }
  if (TEAM_SHELL_TOOLS.has(tool) || tool === 'Shell') {
    return translate('teamPanel.status.command', 'Running a command')
  }
  return null
}

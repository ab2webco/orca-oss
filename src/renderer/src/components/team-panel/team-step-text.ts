import { translate } from '@/i18n/i18n'
import type { AgentToolStep } from '../../../../shared/agent-state-history'
import { TEAM_EDIT_TOOLS, TEAM_SHELL_TOOLS } from '../../../../shared/team-flow-phase'
import { teamToolText } from './team-card-text'

const READ_TOOLS = new Set(['Read', 'read_file', 'read_many_files', 'read', 'view', 'view_file'])
const WRITE_TOOLS = new Set(['Write', 'Create', 'write_file', 'write_to_file', 'create', 'write'])
const SEARCH_TOOLS = new Set([
  'Grep',
  'Glob',
  'grep',
  'glob',
  'search_file_content',
  'grep_search',
  'search_files',
  'find_by_name'
])
const FETCH_TOOLS = new Set([
  'WebFetch',
  'FetchUrl',
  'web_fetch',
  'fetch_content',
  'read_url_content'
])
const WEB_SEARCH_TOOLS = new Set(['WebSearch', 'google_web_search', 'web_search', 'search_web'])

// Why both separators: a Windows host reports `C:\repo\file.ts`, and the step is read from any host.
const fileName = (path: string): string =>
  path
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() || path

/** A finished tool as V30's History words it: a past-tense verb, or a shell step's command alone. */
export function teamStepText({ tool, detail }: AgentToolStep): string {
  if (!detail) {
    return teamToolText(tool, null)
  }
  if (TEAM_SHELL_TOOLS.has(tool)) {
    return detail
  }
  if (READ_TOOLS.has(tool)) {
    return translate('teamPanel.activity.stepRead', 'Read {{target}}', { target: fileName(detail) })
  }
  if (WRITE_TOOLS.has(tool)) {
    return translate('teamPanel.activity.stepWrote', 'Wrote {{target}}', {
      target: fileName(detail)
    })
  }
  if (TEAM_EDIT_TOOLS.has(tool)) {
    return translate('teamPanel.activity.stepEdited', 'Edited {{target}}', {
      target: fileName(detail)
    })
  }
  if (SEARCH_TOOLS.has(tool)) {
    return translate('teamPanel.activity.stepSearched', 'Searched {{target}}', { target: detail })
  }
  if (FETCH_TOOLS.has(tool)) {
    return translate('teamPanel.activity.stepFetched', 'Fetched {{target}}', { target: detail })
  }
  if (WEB_SEARCH_TOOLS.has(tool)) {
    return translate('teamPanel.activity.stepSearchedWeb', 'Searched the web for {{target}}', {
      target: detail
    })
  }
  return teamToolText(tool, detail)
}

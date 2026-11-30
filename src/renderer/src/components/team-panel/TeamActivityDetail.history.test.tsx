// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamActivityRow } from '../../../../shared/team-panel-model-types'
import { TeamActivityDetail } from './TeamActivityDetail'

vi.mock('@/i18n/i18n', () => ({
  getIntlLocale: () => 'en-US',
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    Object.entries(options ?? {}).reduce(
      (text, [name, value]) => text.replace(`{{${name}}}`, String(value)),
      fallback
    )
}))

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
})

const row = (recentSteps: TeamActivityRow['recentSteps']): TeamActivityRow =>
  ({
    paneKey: 'tab:leaf',
    terminalHandle: null,
    worktreeId: 'repo::/w/fix',
    host: { kind: 'local' },
    name: 'fix',
    agentType: 'claude',
    status: 'working',
    condition: 'working',
    since: null,
    liveAction: null,
    model: null,
    account: null,
    repoName: 'orca-oss',
    worktreeName: 'fix',
    isPrimary: false,
    inTeam: false,
    prompt: null,
    ticket: null,
    pr: null,
    lastMessage: null,
    cacheExpiresAt: null,
    ports: [],
    note: null,
    subagentCount: 0,
    recentSteps,
    advisor: null
  }) as TeamActivityRow

function mount(value: TeamActivityRow): HTMLElement {
  const container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  act(() => root?.render(<TeamActivityDetail row={value} now={0} cacheTtlMs={0} />))
  return container
}

// ORCA-1148 (P3): V30's Historial, one line per finished tool, after the facts.
describe('Activity detail history', () => {
  // ORCA-1508: V30 words each step in the past tense ('Leyó merge-queue.md') and a shell step as its command.
  it('words each finished tool in the past tense, newest last', () => {
    const view = mount(
      row([
        { tool: 'Read', detail: '/home/me/repo/docs/merge-queue.md', at: 1 },
        { tool: 'Bash', detail: 'gh run list --event merge_group', at: 2 },
        { tool: 'Edit', detail: 'C:\\repo\\src\\tooltip.tsx', at: 3 },
        { tool: 'write_file', detail: 'notes.md', at: 4 },
        { tool: 'Grep', detail: 'retryConnectionsNow', at: 5 },
        { tool: 'WebFetch', detail: 'https://example.com/a', at: 6 },
        { tool: 'WebSearch', detail: 'merge queue', at: 7 },
        { tool: 'mcp__plane__list_states', detail: 'ORCA', at: 8 },
        { tool: 'TodoWrite', detail: null, at: 9 }
      ])
    )
    const history = view.querySelector('[data-team-activity-history]')
    expect(history?.querySelector('h4')?.textContent).toBe('History')
    expect([...history!.querySelectorAll('li')].map((one) => one.textContent)).toEqual([
      'Read merge-queue.md',
      'gh run list --event merge_group',
      'Edited tooltip.tsx',
      'Wrote notes.md',
      'Searched retryConnectionsNow',
      'Fetched https://example.com/a',
      'Searched the web for merge queue',
      'mcp__plane__list_states · ORCA',
      'Todo write'
    ])
  })

  it('draws no section while no tool has finished', () => {
    expect(mount(row([])).querySelector('[data-team-activity-history]')).toBeNull()
  })
})

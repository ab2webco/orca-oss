// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentSubagentSnapshot } from '../../../../shared/agent-status-types'
import { agentStatusesFrom } from '../../store/slices/agent-statuses-by-pane-key'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))

const { useAppStore } = await import('@/store')
const { TeamSubagentRows } = await import('./TeamSubagentRows')

const MINUTE = 60_000
const NOW = 1_000_000_000

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
  useAppStore.setState({ agentStatusByPaneKey: agentStatusesFrom({}) })
})

async function render(subagents?: AgentSubagentSnapshot[]): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => {
    root.render(
      <TeamSubagentRows card={{ paneKey: 'tab-7:leaf', subagents }} now={NOW} inset="face" />
    )
  })
  return container
}

const rowsOf = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[data-team-subagent]')].map((row) => ({
    state: row.dataset.subagentState,
    tone: row.querySelector('[data-status-tone]')?.getAttribute('data-status-tone'),
    type: row.querySelector('[data-team-subagent-type]')?.textContent,
    meta: row.querySelector('[data-team-subagent-meta]')?.textContent,
    task: row.querySelector('[data-team-subagent-task]')?.textContent ?? null
  }))

describe('TeamSubagentRows', () => {
  it('nests one row per subagent with its type, task, state in the status tones and time since it started', async () => {
    const container = await render([
      {
        id: 'a1',
        agentType: 'Explore',
        description: 'Map sidebar rows',
        state: 'working',
        startedAt: NOW - 3 * MINUTE
      },
      { id: 'a2', description: 'Run the e2e', model: 'haiku', state: 'waiting', startedAt: 0 },
      { id: 'a3', agentType: 'code-reviewer', state: 'idle', startedAt: NOW - 12 * MINUTE }
    ])

    expect(rowsOf(container)).toEqual([
      {
        state: 'working',
        tone: 'info',
        type: 'Explore',
        meta: 'Working · 3 min',
        task: 'Map sidebar rows'
      },
      // Why no age: 0 means its start was never observed.
      {
        state: 'waiting',
        tone: 'attention',
        type: 'Subagent',
        meta: 'Needs you',
        task: 'haiku · Run the e2e'
      },
      { state: 'idle', tone: 'idle', type: 'code-reviewer', meta: 'Idle · 12 min', task: null }
    ])
  })

  it("reads this window's hooks when game.state carries no subagents, as an older host sends", async () => {
    useAppStore.setState({
      agentStatusByPaneKey: agentStatusesFrom({
        'tab-7:leaf': {
          subagents: [{ id: 'a1', agentType: 'Plan', state: 'working', startedAt: NOW - MINUTE }]
        }
      }) as never
    })
    const container = await render(undefined)
    expect(rowsOf(container).map((row) => row.type)).toEqual(['Plan'])
  })

  it("prefers game.state's list, which a remote member's host relays, over this window's", async () => {
    useAppStore.setState({
      agentStatusByPaneKey: agentStatusesFrom({
        'tab-7:leaf': { subagents: [{ id: 'stale', state: 'working', startedAt: 1 }] }
      }) as never
    })
    const container = await render([
      { id: 'a9', agentType: 'Explore', state: 'blocked', startedAt: NOW - MINUTE }
    ])
    expect(rowsOf(container).map((row) => [row.type, row.tone])).toEqual([['Explore', 'attention']])
  })

  it('draws nothing when the agent runs no subagents', async () => {
    const container = await render(undefined)
    expect(container.querySelector('[data-team-subagents]')).toBeNull()
  })
})

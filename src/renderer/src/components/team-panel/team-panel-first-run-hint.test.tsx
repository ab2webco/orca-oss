// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { TeamFirstRunHint } from './team-panel-first-run-hint'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string) => fallback
}))

const { launch } = vi.hoisted(() => ({
  launch: vi.fn((_args: Record<string, unknown>) => ({ tabId: 'tab-new' }))
}))
vi.mock('@/lib/launch-agent-in-new-tab', () => ({ launchAgentInNewTab: launch }))

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
  launch.mockClear()
  useAppStore.setState({ activeWorktreeId: null, activeGroupIdByWorktree: {} })
})

async function render(): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => root.render(<TeamFirstRunHint />))
  return container
}

function button(hint: HTMLElement, name: string): HTMLButtonElement {
  return [...hint.querySelectorAll('button')].find((one) => one.textContent === name)!
}

// ORCA-1304, ORCA-1652: a project with no team offers to start one with buttons, never commands to type.
describe('TeamFirstRunHint', () => {
  it('starts the lead, or the project setup, in a new Claude Agent Teams tab of the open workspace', async () => {
    useAppStore.setState({
      activeWorktreeId: 'wt-1',
      activeGroupIdByWorktree: { 'wt-1': 'group-1' }
    })
    const hint = (await render()).querySelector<HTMLElement>('[data-team-first-run]')!
    expect(hint.textContent).toContain('Start a team')
    expect(hint.textContent).not.toContain('/orca-game')

    await act(async () => button(hint, 'Start the lead').click())
    await act(async () => button(hint, 'Set up the project').click())

    expect(launch.mock.calls.map(([args]) => args)).toEqual([
      {
        agent: 'claude-agent-teams',
        worktreeId: 'wt-1',
        groupId: 'group-1',
        prompt: '/orca-game:lead'
      },
      {
        agent: 'claude-agent-teams',
        worktreeId: 'wt-1',
        groupId: 'group-1',
        prompt: '/orca-game:setup'
      }
    ])
  })

  it('cannot start anything with no workspace open', async () => {
    const hint = (await render()).querySelector<HTMLElement>('[data-team-first-run]')!
    expect(button(hint, 'Start the lead').disabled).toBe(true)
    expect(button(hint, 'Set up the project').disabled).toBe(true)
  })
})

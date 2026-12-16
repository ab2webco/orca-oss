// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamCondition, TeamHost } from '../../../../shared/team-panel-model-types'
import type { GameMemberPhase } from '../../../../shared/orchestrator-game-member-phase'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}))
const callRuntimeRpc = vi.fn(async (..._args: unknown[]) => ({
  send: { handle: 'term_m', accepted: true, bytesWritten: 1 }
}))
vi.mock('@/runtime/runtime-rpc-client', () => ({
  callRuntimeRpc: (...args: unknown[]) => callRuntimeRpc(...args)
}))
const hosts = vi.hoisted(() => ({
  // Why both: the workspace in focus may sit on another host than the one the Team was read from.
  active: null as string | null,
  team: { kind: 'local' } as { kind: 'local' } | { kind: 'environment'; environmentId: string }
}))
vi.mock('@/store', () => ({
  useAppStore: (pick: (state: unknown) => unknown) =>
    pick({ activeWorkspaceExecutionHostId: hosts.active })
}))
vi.mock('@/components/game-inbox/game-owner-questions-client', () => ({
  gameInboxTargetOf: (id: string | null) =>
    id ? { kind: 'environment', environmentId: id } : { kind: 'local' }
}))
vi.mock('./use-team-panel-model', () => ({ useTeamPanelTarget: () => hosts.team }))

import { TeamMemberSteer } from './TeamMemberSteer'

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
  callRuntimeRpc.mockClear()
  hosts.active = null
  hosts.team = { kind: 'local' }
})

async function render(
  over: Partial<{
    condition: TeamCondition
    phase: GameMemberPhase
    agentType: string
    host: TeamHost
    found: boolean
  }> = {}
) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  const card = {
    paneKey: 'tab-1:1',
    name: 'Mochi',
    condition: 'working' as TeamCondition,
    phase: 'working' as GameMemberPhase,
    agentType: 'claude',
    terminalHandle: 'term_m',
    host: { kind: 'local' } as TeamHost,
    found: false,
    ...over
  }
  await act(async () => root.render(<TeamMemberSteer card={card} />))
  return container
}

async function type(container: HTMLElement, text: string) {
  const input = container.querySelector<HTMLInputElement>('[data-team-steer-message]')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => {
    setValue.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return input
}

const submit = (container: HTMLElement) =>
  act(async () => {
    container
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
const click = (container: HTMLElement, selector: string) =>
  act(async () => container.querySelector<HTMLButtonElement>(selector)!.click())
const CLIENT = { id: 'team-panel', type: 'desktop' }

// Why: the lead could steer a member only by typing into its terminal (ORCA-1672).
describe('TeamMemberSteer', () => {
  it("sends the message box's text to the member's pane, as `game say` does", async () => {
    const container = await render()
    const input = await type(container, 'Rebase on main first')

    await submit(container)

    expect(callRuntimeRpc).toHaveBeenCalledWith(
      { kind: 'local' },
      'terminal.send',
      {
        terminal: 'term_m',
        text: 'Rebase on main first',
        enter: true,
        agentPrompt: true,
        client: CLIENT
      },
      { timeoutMs: 15_000 }
    )
    expect(container.querySelector('[data-team-steer-line]')?.textContent).toBe('Sent.')
    expect(input.value).toBe('')
  })

  it('interrupts a working member with one Esc', async () => {
    const container = await render()

    await click(container, '[data-team-steer-interrupt]')

    expect(callRuntimeRpc).toHaveBeenCalledWith(
      { kind: 'local' },
      'terminal.send',
      { terminal: 'term_m', text: '\u001b', client: CLIENT },
      { timeoutMs: 15_000 }
    )
    expect(container.querySelector('[data-team-steer-line]')?.textContent).toBe(
      'Interrupted; its session stays open.'
    )
  })

  it('steers a done member whose PR is open, as `game say` accepts it (review of #1945)', async () => {
    const container = await render({ condition: 'done', phase: 'idle' })
    await type(container, 'Rebase on main')
    await submit(container)
    expect(callRuntimeRpc).toHaveBeenCalledWith(
      { kind: 'local' },
      'terminal.send',
      expect.objectContaining({ terminal: 'term_m', text: 'Rebase on main', agentPrompt: true }),
      { timeoutMs: 15_000 }
    )
  })

  it('offers Interrupt on a member no fresh hook confirms, as `game interrupt` sends it', async () => {
    const container = await render({ condition: 'working', phase: 'unknown' })
    await click(container, '[data-team-steer-interrupt]')
    expect(callRuntimeRpc).toHaveBeenCalledWith(
      { kind: 'local' },
      'terminal.send',
      { terminal: 'term_m', text: '\u001b', client: CLIENT },
      { timeoutMs: 15_000 }
    )
  })

  it("reaches a paired host's member on that host", async () => {
    const container = await render({
      host: { kind: 'remote', name: 'm1', environmentId: 'env_m1', reachable: true }
    })
    await type(container, 'Push the fix')

    await submit(container)

    expect(callRuntimeRpc.mock.calls[0]?.[0]).toEqual({
      kind: 'environment',
      environmentId: 'env_m1'
    })
  })

  it("sends a local member's steer to the Team's host, not the focused workspace's (review of #1945)", async () => {
    hosts.active = 'env_focused'
    hosts.team = { kind: 'environment', environmentId: 'env_team' }
    const container = await render()
    await type(container, 'Push the fix')

    await submit(container)
    await click(container, '[data-team-steer-interrupt]')

    expect(callRuntimeRpc.mock.calls.map((one) => one[0])).toEqual([
      { kind: 'environment', environmentId: 'env_team' },
      { kind: 'environment', environmentId: 'env_team' }
    ])
  })

  it("starts the next member's Home with an empty box and no result line (review of #1945)", async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push(root)
    const base = {
      phase: 'working' as GameMemberPhase,
      agentType: 'claude',
      host: { kind: 'local' } as TeamHost,
      found: false
    }
    const mochi = { ...base, paneKey: 'tab-1:1', name: 'Mochi', terminalHandle: 'term_m' }
    const pip = { ...base, paneKey: 'tab-2:1', name: 'Pip', terminalHandle: 'term_p' }
    await act(async () => root.render(<TeamMemberSteer card={mochi} />))
    await click(container, '[data-team-steer-interrupt]')
    await type(container, 'half a thought for Mochi')

    await act(async () => root.render(<TeamMemberSteer card={pip} />))

    expect(container.querySelector<HTMLInputElement>('[data-team-steer-message]')?.value).toBe('')
    expect(container.querySelector('[data-team-steer-line]')).toBeNull()
  })

  it('blocks Send and Interrupt while the member waits on a question', async () => {
    const container = await render({ condition: 'waiting', phase: 'needs-you' })

    expect(container.querySelector<HTMLInputElement>('[data-team-steer-message]')?.disabled).toBe(
      true
    )
    expect(
      container.querySelector<HTMLButtonElement>('[data-team-steer-interrupt]')?.disabled
    ).toBe(true)
  })

  it('offers the model picker on a Claude member only', async () => {
    expect(
      (await render({ condition: 'idle', phase: 'idle' })).querySelector('[data-team-steer-model]')
    ).not.toBeNull()
    expect(
      (await render({ condition: 'idle', phase: 'idle', agentType: 'codex' })).querySelector(
        '[data-team-steer-model]'
      )
    ).toBeNull()
  })

  it('is not shown for a member that is not running, a found session or an unreachable host', async () => {
    expect(
      (await render({ condition: 'done', phase: 'finished' })).querySelector(
        '[data-team-member-steer]'
      )
    ).toBeNull()
    expect((await render({ found: true })).querySelector('[data-team-member-steer]')).toBeNull()
    expect(
      (
        await render({
          host: { kind: 'remote', name: 'm1', environmentId: 'env_m1', reachable: false }
        })
      ).querySelector('[data-team-member-steer]')
    ).toBeNull()
  })
})

// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamCondition } from '../../../../shared/team-panel-model-types'
import { TeamMemberCancelLaunchAction } from './TeamMemberCancelLaunchAction'
import { teamMemberCardLine } from './team-card-line'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}))
const send = vi.fn(async () => true)
let lead: typeof send | null = send
vi.mock('./use-team-lead-prompt', () => ({ useTeamLeadPrompt: () => lead }))

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
  send.mockClear()
  lead = send
})

async function render(condition: TeamCondition = 'queued') {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  const ticket = { identifier: 'ORCA-6', title: null, url: null, statusGroup: null }
  await act(async () =>
    root.render(
      <TeamMemberCancelLaunchAction
        card={{ paneKey: 'queued:ORCA-6', name: 'Ginebra', condition, ticket }}
      />
    )
  )
  return container
}

const click = (button: Element | null | undefined) =>
  act(async () => (button as HTMLButtonElement).click())
const buttonNamed = (container: HTMLElement, text: string) =>
  [...container.querySelectorAll('button')].find((one) => one.textContent === text)

// Why: a queued launch waited up to 20 min per slot, or forever on low memory, with no way out (ORCA-1480).
describe('TeamMemberCancelLaunchAction', () => {
  it('asks first, then has the lead cancel this queued launch by its ticket', async () => {
    const container = await render()

    await click(container.querySelector('[data-team-cancel-launch]'))
    expect(send).not.toHaveBeenCalled()
    expect(container.textContent).toContain('Cancel the launch of Ginebra?')

    await click(buttonNamed(container, 'Keep it queued'))
    expect(send).not.toHaveBeenCalled()

    await click(container.querySelector('[data-team-cancel-launch]'))
    await click(buttonNamed(container, 'Cancel launch'))
    expect(send).toHaveBeenCalledWith(
      'cancel-launch:ORCA-6',
      'Cancel the queued launch of Ginebra with `orca game cancel-launch ORCA-6` and tell me only the result.',
      'Cancel launch Ginebra'
    )
  })

  it('is offered only on a queued card with a lead pane to run it', async () => {
    expect((await render('paused')).querySelector('[data-team-cancel-launch]')).toBeNull()
    lead = null
    expect((await render()).querySelector('[data-team-cancel-launch]')).toBeNull()
  })

  it("names the queued card's place and what holds it in its line", () => {
    const line = teamMemberCardLine({
      status: 'idle',
      needsYou: false,
      ask: null,
      condition: 'queued',
      liveAction: null,
      pr: null,
      queue: { position: 2, waitingOn: 'the setup slot, held by acme · Arturo · ORCA-4' }
    })
    expect(line).toEqual({
      text: 'Queued #2 · waiting on the setup slot, held by acme · Arturo · ORCA-4',
      attention: false
    })
  })
})

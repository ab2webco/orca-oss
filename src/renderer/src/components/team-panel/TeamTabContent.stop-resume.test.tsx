// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamLeadCard, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { TeamTabContent } from './TeamTabContent'
import { teamStopResumeOf } from './use-team-stop-resume'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))

const roots: ReturnType<typeof createRoot>[] = []

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
})

const lead = {
  paneKey: 'pane-lead',
  terminalHandle: 'term-lead',
  worktreeId: 'wt-lead',
  host: { kind: 'local' },
  name: 'Castle',
  agentType: 'claude',
  status: 'idle',
  condition: 'idle',
  since: 0,
  liveAction: null,
  model: null,
  account: null,
  characterKey: null,
  branch: 'main',
  ownerAsk: null
} as unknown as TeamLeadCard

const model = (stopped: TeamPanelGameModel['stopped']): TeamPanelGameModel =>
  ({
    kind: 'team',
    lead,
    advisor: null,
    members: [],
    xp: null,
    arcade: null,
    stopped,
    actions: []
  }) as unknown as TeamPanelGameModel

async function render(value: TeamPanelGameModel, onResume: (() => Promise<void>) | null) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => {
    root.render(
      <TeamTabContent
        model={value}
        look="plain"
        selectTab={vi.fn()}
        now={0}
        onResume={onResume}
        onOpenTasks={vi.fn()}
      />
    )
  })
  return container
}

const resumeButton = (container: HTMLElement): HTMLButtonElement | null =>
  container.querySelector('button[data-team-stop-resume]')

describe('Resume on the STOP banner (ORCA-1484)', () => {
  it('offers Resume beside the STOP and runs it once on click', async () => {
    const onResume = vi.fn(async () => {})
    const container = await render(model({ since: null, by: 'lead' }), onResume)

    expect(container.querySelector('[data-team-stop]')?.textContent).toContain('Stopped by lead')
    await act(async () => resumeButton(container)!.click())
    expect(onResume).toHaveBeenCalledTimes(1)
  })

  it('shows no Resume without a STOP or without a way to clear it', async () => {
    expect(
      resumeButton(
        await render(
          model(null),
          vi.fn(async () => {})
        )
      )
    ).toBeNull()
    expect(resumeButton(await render(model({ since: null, by: 'lead' }), null))).toBeNull()
  })
})

describe('teamStopResumeOf', () => {
  const target = { kind: 'local' } as const

  it("clears the STOP of the lead's project on its host, then refreshes the panel", async () => {
    const call = vi.fn(async () => ({ stopped: null, changed: true }))
    const refresh = vi.fn()
    const resume = teamStopResumeOf({
      stopped: true,
      target,
      leadWorktreeId: 'wt-lead',
      call: call as never,
      refresh
    })

    await resume!()
    expect(call).toHaveBeenCalledWith(
      target,
      'game.stopSwitch',
      { worktreeId: 'wt-lead', set: false },
      { timeoutMs: 15_000 }
    )
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('reports a failed clear and still refreshes', async () => {
    const failed = vi.fn()
    const refresh = vi.fn()
    const resume = teamStopResumeOf({
      stopped: true,
      target,
      leadWorktreeId: 'wt-lead',
      call: (async () => {
        throw new Error('host gone')
      }) as never,
      refresh,
      failed
    })

    await resume!()
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ message: 'host gone' }))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('is null when nothing is stopped or the lead has no worktree', () => {
    expect(teamStopResumeOf({ stopped: false, target, leadWorktreeId: 'wt-lead' })).toBeNull()
    expect(teamStopResumeOf({ stopped: true, target, leadWorktreeId: null })).toBeNull()
  })
})

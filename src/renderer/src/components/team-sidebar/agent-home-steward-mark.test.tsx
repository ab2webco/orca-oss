// @vitest-environment happy-dom

import { act } from 'react'
import { fireEvent } from '@testing-library/react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useTeamSceneHover } from '@/components/team-scene/team-scene-hit'
import type { TeamSteward } from '../../../../shared/team-panel-steward'
import { TEAM_STEWARD_RECENT_MS } from '../../../../shared/team-steward-recent'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))

const { AgentHomeStewardMark } = await import('./agent-home-steward-mark')

const NOW = 1_000_000_000
const RAISED: TeamSteward = {
  phase: 'implement',
  plan: 'following',
  steps: [
    {
      at: NOW - 60_000,
      moment: 'edit',
      from: 'Sonnet 5.5 · medium',
      to: 'Opus 5.5 · high',
      applied: true,
      lift: 'raise'
    }
  ]
}
const NONE: TeamSteward = { phase: null, plan: 'none', steps: [] }

let root: Root | null = null
let host: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
  useTeamSceneHover.getState().set(null)
})

function render(steward: TeamSteward | null, now = NOW): HTMLDivElement {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <TooltipProvider>
        <AgentHomeStewardMark steward={steward} now={now} />
      </TooltipProvider>
    )
  )
  return host
}

const face = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('[data-agent-home-steward]')

describe('AgentHomeStewardMark', () => {
  it('draws nothing while the team has no steward', () => {
    expect(face(render(null))).toBeNull()
  })

  // Why: the owner read the muted "Steward · no change yet" line as outside the team (ORCA-1692).
  it('names the steward and says it has made no change yet, with no arrow on its face', () => {
    const mark = face(render(NONE))
    expect(mark?.getAttribute('aria-label')).toBe('Orca steward: No change yet')
    expect(mark?.querySelector('[data-team-steward-mark]')).toBeNull()
  })

  it('names its last change and signs a recent raise once, on its face', () => {
    const mark = face(render(RAISED))
    expect(mark?.getAttribute('aria-label')).toMatch(
      /^Orca steward: Last change: ↑ Up to Opus 5\.5 · high, /
    )
    const arrow = mark?.querySelector('[data-team-steward-mark]')
    expect(arrow?.getAttribute('data-team-steward-mark')).toBe('raise')
    expect(arrow?.textContent).toBe('↑')
  })

  it('drops the arrow once the change is no longer recent, and keeps naming it', () => {
    const mark = face(render(RAISED, NOW + TEAM_STEWARD_RECENT_MS))
    expect(mark?.querySelector('[data-team-steward-mark]')).toBeNull()
    expect(mark?.getAttribute('aria-label')).toContain('↑ Up to Opus 5.5 · high')
  })

  it("lights the scene's steward while it is hovered", () => {
    const mark = face(render(RAISED))!
    act(() => void fireEvent.pointerEnter(mark))
    expect(useTeamSceneHover.getState().key).toBe('steward')
    act(() => void fireEvent.pointerLeave(mark))
    expect(useTeamSceneHover.getState().key).toBeNull()
  })

  it('opens its latest changes on a click', () => {
    const mark = face(render(RAISED))!
    expect(document.querySelector('[data-agent-home-steward-changes]')).toBeNull()
    act(() => {
      mark.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
      mark.click()
    })
    const changes = document.querySelector('[data-agent-home-steward-changes]')
    expect(changes?.textContent).toContain('Orca steward, latest changes')
    expect(changes?.querySelectorAll('[data-team-steward-step]')).toHaveLength(1)
  })

  // The checks the member card's folded line carried, now on the changes its face opens.
  it('opens its plan and latest moves, oldest first, marking one not applied', () => {
    const mark = face(
      render({
        phase: 'implement',
        plan: 'deviated',
        steps: [
          {
            at: NOW,
            moment: 'plan',
            from: 'Haiku 5.5 · low',
            to: 'Sonnet 5.5 · medium',
            applied: true,
            lift: 'raise'
          },
          {
            at: NOW,
            moment: 'edit',
            from: 'Sonnet 5.5 · medium',
            to: 'Opus 5.5 · high',
            applied: false,
            lift: 'raise'
          }
        ]
      })
    )!
    expect(document.querySelectorAll('[data-team-steward-step]')).toHaveLength(0)
    act(() => mark.click())
    const changes = document.querySelector('[data-agent-home-steward-changes]')!
    expect(changes.querySelector('[data-team-steward-plan]')?.textContent).toBe(
      'Off the plan · implement'
    )
    const steps = [...changes.querySelectorAll('[data-team-steward-step]')].map(
      (one) => one.textContent
    )
    expect(steps).toHaveLength(2)
    expect(steps[0]).toContain("the lead's plan · Haiku 5.5 · low → Sonnet 5.5 · medium")
    expect(steps[1]).toMatch(
      /editing code · Sonnet 5\.5 · medium → Opus 5\.5 · high \(not applied\)$/
    )
    expect(changes.textContent).not.toContain('next turn')
    // The last applied change is the one its hover names; one not applied draws no arrow.
    expect(mark.getAttribute('aria-label')).toContain('↑ Up to Sonnet 5.5 · medium')
  })

  it('draws no arrow on its face for a recent move that was not applied', () => {
    const mark = face(
      render({
        ...RAISED,
        steps: [{ ...RAISED.steps[0]!, applied: false }]
      })
    )!
    expect(mark.querySelector('[data-team-steward-mark]')).toBeNull()
    expect(mark.getAttribute('aria-label')).toBe('Orca steward: No change yet')
  })

  // Why both: the face is a tooltip around a popover trigger, and either could keep the other shut.
  it('shows its tooltip again on a second hover, and after its changes open and close', async () => {
    const mark = face(render(RAISED))!
    const tip = () => document.querySelector('[data-slot="tooltip-content"]')
    const hover = async () => {
      await act(async () => {
        fireEvent.pointerEnter(mark, { pointerType: 'mouse' })
        fireEvent.pointerMove(mark, { pointerType: 'mouse' })
        await new Promise((done) => setTimeout(done, 450))
      })
    }
    const leave = async () => {
      await act(async () => {
        fireEvent.pointerLeave(mark, { pointerType: 'mouse' })
        await new Promise((done) => setTimeout(done, 450))
      })
    }
    await hover()
    expect(tip()?.textContent).toContain('Orca steward')
    await leave()
    expect(tip()).toBeNull()
    await hover()
    expect(tip()?.textContent).toContain('Orca steward')
    act(() => mark.click())
    expect(document.querySelector('[data-agent-home-steward-changes]')).not.toBeNull()
    act(() => void fireEvent.keyDown(document.activeElement ?? mark, { key: 'Escape' }))
    expect(document.querySelector('[data-agent-home-steward-changes]')).toBeNull()
    await leave()
    await hover()
    expect(tip()?.textContent).toContain('Orca steward')
  })

  it('says no change yet in the changes it opens when it has none', () => {
    const mark = face(render(NONE))!
    act(() => mark.click())
    const changes = document.querySelector('[data-agent-home-steward-changes]')
    expect(changes?.textContent).toContain('No change yet')
  })
})

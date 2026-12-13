import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import type { TeamLeadCard } from '../../../src/shared/team-panel-model-types'
import { teamCardWordsOf } from './team-card-words'
import { TeamLeadCardView } from './TeamLeadCards'

const lead = (at: number) =>
  ({
    name: 'Lead',
    host: { kind: 'local' },
    status: 'working',
    condition: 'working',
    liveAction: null,
    model: { label: 'Opus 5.5', effort: 'high', source: 'steward' },
    steward: {
      phase: null,
      plan: 'none',
      steps: [
        {
          at,
          moment: 'lead-review',
          from: 'Opus 5.5 · medium',
          to: 'Opus 5.5 · high',
          applied: true,
          lift: 'raise'
        }
      ]
    }
  }) as unknown as TeamLeadCard

const meta = (): string =>
  [...document.body.querySelectorAll<HTMLElement>('div')]
    .filter((one) => one.childElementCount === 0)
    .map((one) => one.textContent ?? '')
    .find((one) => one.includes('Opus')) ?? ''

let root: ReturnType<typeof createRoot> | null = null
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})
const show = (card: TeamLeadCard) => {
  const el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  act(() =>
    root!.render(
      <TeamLeadCardView lead={card} memberCount={2} hostName={null} words={teamCardWordsOf('en')} />
    )
  )
}

// ORCA-1692, Sprout's capture: the lead read 'Opus · high · ↑ high'.
describe('TeamLeadCardView', () => {
  it('shows the steward pick with its arrow in place of the model while recent, and the model after', () => {
    show(lead(Date.now() - 1000))
    expect(meta()).toMatch(/^↑ Opus 5\.5 · high · /)
    act(() => root?.unmount())
    show(lead(Date.now() - 10 * 60_000))
    expect(meta()).toMatch(/^Opus 5\.5 · high · /)
    expect(meta()).not.toContain('↑')
  })
})

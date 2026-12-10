// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  TeamMachine,
  TeamPanelModel,
  TeamQueueEntry
} from '../../../../shared/team-panel-model-types'
import { TeamPanelMachinesTab } from './team-panel-machines-tab'
import { TeamPanelQueueSection } from './team-panel-queue-section'

vi.mock('@/i18n/i18n', () => ({
  getIntlLocale: () => 'en-US',
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    Object.entries(options ?? {}).reduce(
      (text, [name, value]) => text.replace(`{{${name}}}`, String(value)),
      fallback
    )
}))

const { useTeamLeadPrompt } = vi.hoisted(() => ({
  useTeamLeadPrompt: vi.fn((): ((...args: string[]) => void) | null => null)
}))

vi.mock('./use-team-lead-prompt', () => ({ useTeamLeadPrompt }))

const GB = 1024 ** 3
const model = {} as TeamPanelModel
const selectTab = vi.fn()

let root: Root | null = null
let host: HTMLElement | null = null

function mount(node: React.JSX.Element): HTMLElement {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root?.render(node))
  return host
}

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

const queueEntry = (over: Partial<TeamQueueEntry> = {}): TeamQueueEntry => ({
  label: '#915',
  title: 'Launch E2E',
  url: 'https://example.test/915',
  position: 1,
  state: 'checks',
  status: 'working',
  since: null,
  longWaitHours: null,
  memberKey: null,
  ...over
})

const queue = (value: TeamQueueEntry[]): HTMLElement =>
  mount(<TeamPanelQueueSection entries={value} />)

describe('TeamPanelQueueSection', () => {
  it('draws the position, the label and the title, linked to the PR', () => {
    const view = queue([queueEntry({ position: 2 })])
    const link = view.querySelector('a[data-team-queue="#915"]')

    expect(link?.getAttribute('href')).toBe('https://example.test/915')
    expect(link?.textContent).toContain('2')
    expect(link?.textContent).toContain('Launch E2E')
    expect(link?.textContent).toContain('In checks')
  })

  it.each([
    ['waiting', 'In queue'],
    ['failed', 'Failed']
  ] as const)('names %s', (state, word) => {
    expect(queue([queueEntry({ state })]).textContent).toContain(word)
  })

  it('says how long a stuck entry has waited', () => {
    const view = queue([queueEntry({ state: 'waiting', status: 'risk', longWaitHours: 2 })])

    expect(view.textContent).toContain('For 2 h')
    expect(view.textContent).not.toContain('In queue')
  })
})

const machine = (over: Partial<TeamMachine> = {}): TeamMachine => ({
  host: { kind: 'remote', name: 'm1', environmentId: null, reachable: true },
  running: 0,
  cap: 5,
  launch: { kind: 'ready' },
  status: 'idle',
  reading: {
    kind: 'ok',
    cpuCoreCount: 8,
    totalMemory: 32 * GB,
    availableMemory: 28 * GB,
    loadAverage1m: 1
  },
  ...over
})

const machines = (value: TeamMachine[]): HTMLElement =>
  mount(<TeamPanelMachinesTab value={value} model={model} selectTab={selectTab} />)

describe('TeamPanelMachinesTab', () => {
  it('reads a free host with its memory in use', () => {
    const view = machines([machine()])

    expect(view.textContent).toContain('m1')
    expect(view.textContent).toContain('Free')
    expect(view.textContent).toContain('Memory13%')
  })

  it('names the local machine in the UI language', () => {
    expect(machines([machine({ host: { kind: 'local' } })]).textContent).toContain('This computer')
  })

  it('counts agents against the cap, and alone when the host has none', () => {
    expect(machines([machine({ running: 3, status: 'working' })]).textContent).toContain(
      '3 of 5 agents'
    )
    act(() => root?.unmount())
    expect(machines([machine({ running: 3, cap: null, status: 'working' })]).textContent).toContain(
      '3 agents'
    )
  })

  it('says one agent in the singular', () => {
    const text = machines([machine({ running: 1, cap: null, status: 'working' })]).textContent
    expect(text).toContain('1 agent')
    expect(text).not.toContain('1 agents')
  })

  // Why no bar: a figure with no reading behind it would be invented.
  it('shows what it knows of a host with no reading', () => {
    const view = machines([
      machine({ running: 2, cap: null, status: 'working', reading: { kind: 'unread' } })
    ])
    expect(view.textContent).toContain('2 agents')
    expect(view.querySelector('[role="img"]')).toBeNull()
  })

  it('says low memory rather than the agent count', () => {
    const view = machines([machine({ running: 2, status: 'risk' })])

    expect(view.textContent).toContain('Low memory')
    expect(view.textContent).not.toContain('2 of 5')
  })

  it('fills the bar with the memory in use, and says so to a screen reader', () => {
    const view = machines([machine()])
    const bar = view.querySelector('[role="img"]')

    expect(bar?.getAttribute('aria-label')).toBe('Memory used 13%')
    const fill = bar?.firstElementChild as HTMLElement | null | undefined
    expect(fill?.style.transform).toBe('scaleX(0.13)')
  })

  // Why: V28's state-empty-hosts keeps this machine's row and offers pairing below it.
  it('offers pairing under this machine alone, and not beside another host', () => {
    const alone = machines([machine({ host: { kind: 'local' } })])
    expect(alone.textContent).toContain('Memory13%')
    expect(alone.textContent).toContain('Only this machine')
    expect(alone.textContent).toContain('Pair another machine to spread agents across hosts.')
    act(() => root?.unmount())
    expect(machines([machine({ host: { kind: 'local' } }), machine()]).textContent).not.toContain(
      'Only this machine'
    )
  })

  it('draws an unreachable host as offline, with no invented figures', () => {
    const view = machines([
      machine({ status: 'attention', reading: { kind: 'unreachable', lastSeenAt: null } })
    ])

    expect(view.textContent).toContain('Offline')
    expect(view.textContent).not.toContain('GB')
    expect(view.querySelector('[role="img"]')).toBeNull()
  })
})

describe('status marks, as V28 draws them', () => {
  const glyphs = (view: HTMLElement): (string | null)[] =>
    [...view.querySelectorAll('[data-status-glyph]')].map((one) =>
      one.getAttribute('data-status-glyph')
    )

  it('spins for a queue entry in checks', () => {
    expect(glyphs(queue([queueEntry()]))).toEqual(['spinner'])
  })

  it('marks an offline machine with a question and a busy one with a spinner', () => {
    expect(
      glyphs(
        machines([
          machine({ status: 'attention', reading: { kind: 'unreachable', lastSeenAt: null } }),
          machine({
            host: { kind: 'local' },
            running: 2,
            status: 'working'
          })
        ])
      )
    ).toEqual(['question', 'spinner'])
  })
})

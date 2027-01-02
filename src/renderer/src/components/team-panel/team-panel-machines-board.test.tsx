// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamMachine, TeamPanelModel } from '../../../../shared/team-panel-model-types'
import { TeamPanelMachinesTab } from './team-panel-machines-tab'

vi.mock('@/i18n/i18n', () => ({
  getIntlLocale: () => 'en-US',
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    Object.entries(options ?? {}).reduce(
      (text, [name, value]) => text.replace(`{{${name}}}`, String(value)),
      fallback
    )
}))

const GB = 1024 ** 3

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
})

type Reading = Extract<TeamMachine['reading'], { kind: 'ok' }>

const reading = (over: Partial<Reading> = {}): Reading => ({
  kind: 'ok',
  cpuCoreCount: 10,
  totalMemory: 32 * GB,
  availableMemory: 24 * GB,
  loadAverage1m: 2.5,
  cpuUsagePercent: 42,
  workspaceDiskTotal: 500 * GB,
  workspaceDiskFree: 125 * GB,
  ...over
})

const machine = (name: string, over: Partial<TeamMachine> = {}): TeamMachine => ({
  host: { kind: 'remote', name, environmentId: null, reachable: true },
  running: 0,
  cap: 4,
  status: 'idle',
  launch: { kind: 'ready' },
  reading: reading(),
  ...over
})

const member = (name: string, ticket: string) => ({
  host: { kind: 'remote', name, environmentId: null, reachable: true },
  ticket: { identifier: ticket, title: null, url: null, statusGroup: null }
})

const model = {
  kind: 'team',
  members: [member('busybox', 'LAB-7'), member('busybox', 'LAB-9')]
} as unknown as TeamPanelModel

function mount(value: TeamMachine[]): HTMLElement {
  const container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  act(() => root?.render(<TeamPanelMachinesTab value={value} model={model} selectTab={() => {}} />))
  return container
}

const remount = (value: TeamMachine[]): HTMLElement => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  return mount(value)
}

const rowOf = (view: HTMLElement, name: string): HTMLElement =>
  view.querySelector(`[data-team-machine="${name}"]`)!

const gauge = (row: HTMLElement, name: string): string | null | undefined =>
  row.querySelector(`[data-team-machine-gauge="${name}"]`)?.textContent

const BUSY = machine('busybox', {
  running: 2,
  status: 'working',
  reading: reading({ cpuUsagePercent: 96, loadAverage1m: 12.6 })
})

describe('Machines board rows (ORCA-1252)', () => {
  it('draws a calm host collapsed, with its CPU, memory and disk in use', () => {
    const row = rowOf(mount([machine('studio')]), 'studio')

    expect(row.getAttribute('data-state')).toBe('closed')
    expect(gauge(row, 'cpu')).toBe('CPU42%')
    expect(gauge(row, 'memory')).toBe('Memory25%')
    expect(gauge(row, 'disk')).toBe('Disk75%')
    expect(row.textContent).not.toContain('GB free')
  })

  // Why: an older Orca sends no CPU or disk, and a 0 would read as an idle, empty host.
  it("shows an older host's missing CPU and disk as unknown, never 0", () => {
    const older = reading()
    delete older.cpuUsagePercent
    delete older.workspaceDiskTotal
    delete older.workspaceDiskFree
    const row = rowOf(mount([machine('veteran', { reading: older })]), 'veteran')

    expect(gauge(row, 'cpu')).toBe('CPU—')
    expect(gauge(row, 'disk')).toBe('Disk—')
    expect(row.textContent).not.toContain('0%')
    expect(row.querySelector('[data-team-machine-gauge="cpu"] [role="img"]')).toBeNull()
  })

  // Why: a host that could only read free pages has memory to spare as often as not (ORCA-1836).
  it('shows memory unknown, never low, for a host that sent only free pages', () => {
    const pages = reading({ availableMemory: 0.1 * GB, availableMemoryUnknown: true })
    const calm = rowOf(mount([machine('pages', { reading: pages })]), 'pages')

    expect(gauge(calm, 'memory')).toBe('Memory—')
    expect(calm.textContent).not.toContain('Low memory')
    expect(calm.getAttribute('data-state')).toBe('closed')

    const busy = reading({ ...pages, cpuUsagePercent: 96 })
    const open = rowOf(remount([machine('pages', { reading: busy })]), 'pages')
    const memory = open.querySelector('[data-team-machine-readout="memory"]')?.textContent

    expect(open.getAttribute('data-state')).toBe('open')
    expect(memory).toBe('MemoryUnknown')
    expect(open.textContent).not.toContain('0.1 of 32 GB free')
  })

  it('opens a busy host at first, with its readouts, load, cores and tickets', () => {
    const row = rowOf(mount([machine('studio'), BUSY]), 'busybox')

    expect(row.getAttribute('data-state')).toBe('open')
    expect(row.textContent).toContain('Busy · 2 of 4 agents')
    expect(row.textContent).toContain('load 12.6 · 10 cores')
    expect(row.textContent).toContain('24 of 32 GB free')
    expect(row.textContent).toContain('125 of 500 GB free')
    expect(row.textContent).toContain('LAB-7')
    expect(row.textContent).toContain('LAB-9')
  })

  // Why fresh names: the choice outlives a mount, as it must outlive a tab switch.
  it('keeps a host open or closed as the user left it while the panel stays open', () => {
    const hot = { ...BUSY, host: { ...BUSY.host, name: 'hot' } } as TeamMachine
    let view = mount([machine('keeper'), hot])
    act(() => rowOf(view, 'keeper').querySelector('button')!.click())
    act(() => rowOf(view, 'hot').querySelector('button')!.click())

    view = remount([machine('keeper'), hot])

    expect(rowOf(view, 'keeper').getAttribute('data-state')).toBe('open')
    expect(rowOf(view, 'hot').getAttribute('data-state')).toBe('closed')
    expect(rowOf(view, 'keeper').textContent).toContain('24 of 32 GB free')
  })

  it('says one free slot in the singular', () => {
    const row = rowOf(
      mount([{ ...BUSY, host: { ...BUSY.host, name: 'single' }, running: 3 } as TeamMachine]),
      'single'
    )

    expect(row.textContent).toContain('1 slot free')
    expect(row.textContent).not.toContain('1 slots')
  })

  // Why: these lines tell the person what to do, so an ellipsis would hide the instruction.
  it('never cuts the status or the note that says what to do', () => {
    const row = rowOf(
      mount([
        machine('unready', {
          launch: { kind: 'unregistered', project: 'lab', reason: 'not here' },
          status: 'attention'
        })
      ]),
      'unready'
    )
    const status = row.querySelector('[data-team-machine-status]')
    const note = row.querySelector('[data-team-machine-launch]')

    expect(status?.textContent).toContain('Not registered')
    expect(
      row.querySelector('[data-team-machine-status] .truncate, [data-team-machine-status].truncate')
    ).toBeNull()
    expect(note?.className).not.toMatch(/line-clamp|truncate/)
  })

  it('names a low workspaces disk in the warning tone', () => {
    const low = machine('tight', { reading: reading({ workspaceDiskFree: 6 * GB }) })
    const row = rowOf(mount([low]), 'tight')

    expect(row.textContent).toContain('Low disk')
    expect(
      row.querySelector('[data-team-machine-readout="disk"] .text-status-warning')
    ).not.toBeNull()
  })
})

describe("each host's advisor (ORCA-1606)", () => {
  it('says on each row whether the advisor routes there, and why', () => {
    const at = (advisor: object) => reading({ advisor } as Partial<Reading>)
    const view = mount([
      machine('studio', { reading: at({ installed: false, router: 'off', hooks: 'none' }) }),
      machine('imac', { reading: at({ installed: true, router: 'active', hooks: 'none' }) }),
      machine('m1', { reading: at({ installed: false, router: 'off', hooks: 'both' }) }),
      machine('mini', { reading: at({ installed: true, router: 'shadow', hooks: 'none' }) }),
      machine('older')
    ])
    const advisorOf = (name: string) =>
      rowOf(view, name).querySelector('[data-team-machine-advisor]')

    expect(
      ['studio', 'imac', 'm1', 'mini'].map((name) => [
        advisorOf(name)?.getAttribute('data-team-machine-advisor'),
        advisorOf(name)?.textContent
      ])
    ).toEqual([
      ['none', 'Advisor not installed'],
      ['routing', 'Advisor routing: router on, no Agent hooks'],
      ['routing', 'Advisor routing: no mod, Agent hooks in home and account settings'],
      ['idle', 'Advisor not routing: router measuring, no Agent hooks']
    ])
    expect(advisorOf('older')).toBeNull()
  })
})

describe('Machines summary strip (ORCA-1252)', () => {
  const strip = (view: HTMLElement) => view.querySelector('[data-team-machines-summary]')!
  const figure = (view: HTMLElement, name: string): string | null | undefined =>
    strip(view).querySelector(`[data-team-machines-figure="${name}"]`)?.textContent

  it('sums the hosts ready to launch, the agents and the busy or low hosts', () => {
    const view = mount([
      machine('studio', { running: 1, status: 'working' }),
      BUSY,
      machine('blocked', { launch: { kind: 'refused', reason: 'no' }, status: 'attention' }),
      machine('away', { status: 'attention', reading: { kind: 'unreachable', lastSeenAt: null } })
    ])

    expect(figure(view, 'ready')).toContain('2 of 4')
    expect(figure(view, 'ready')).toContain("1 can't launch")
    expect(figure(view, 'ready')).toContain('1 offline')
    expect(figure(view, 'agents')).toContain('3 of 12')
    expect(figure(view, 'agents')).toContain('5 slots free')
    expect(figure(view, 'warned')).toContain('busybox')
    expect(
      strip(view).querySelector('[data-team-machines-figure="warned"] .text-status-warning')
    ).not.toBeNull()
  })

  it('is not drawn for this machine alone', () => {
    const view = mount([machine('studio', { host: { kind: 'local' } })])

    expect(view.querySelector('[data-team-machines-summary]')).toBeNull()
  })
})

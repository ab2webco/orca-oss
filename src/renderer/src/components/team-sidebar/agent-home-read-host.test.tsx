// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import type {
  TeamAgentFacts,
  TeamHost,
  TeamMemberCard
} from '../../../../shared/team-panel-model-types'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))
let readTarget: RuntimeClientTarget | null = null
vi.mock('@/components/team-panel/use-team-panel-model', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTeamReadTarget: () => readTarget
}))

const { useAppStore } = await import('@/store')
const { teamLocalHostLabel } = await import('@/lib/team-local-host-label')
const { hostDisplayLabel } = await import('@/lib/local-host-display-label')
const { AgentHomeHeader } = await import('./agent-home-parts')
const { AgentHomeNowRow } = await import('./agent-home-now-row')

const PAIRED: RuntimeClientTarget = { kind: 'environment', environmentId: 'env-m1' }
const LOCAL: RuntimeClientTarget = { kind: 'local' }

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeEach(() => {
  // This window is a client of m1, the paired server the team below was read from.
  useAppStore.setState({
    runtimeEnvironments: [{ id: 'env-m1', name: 'm1' }] as never,
    settings: { ...useAppStore.getState().settings, activeRuntimeEnvironmentId: 'env-m1' } as never
  })
})

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  readTarget = null
})

function mount(node: React.JSX.Element): HTMLDivElement {
  act(() => root?.unmount())
  container?.remove()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root!.render(<TooltipProvider>{node}</TooltipProvider>))
  return container
}

function leadMeta(target: RuntimeClientTarget | null): string {
  readTarget = target
  const facts = { paneKey: 'pane-lead', name: 'Rhea', host: { kind: 'local' } }
  const view = mount(
    <AgentHomeHeader
      role="lead"
      facts={facts as unknown as TeamAgentFacts}
      tone="working"
      characterKey={null}
      title="Lead"
      ticket={null}
      line="Working"
      lineAsks={false}
      repoId={null}
      project="orca-1833"
      actions={null}
    />
  )
  return view.querySelector('[data-agent-home-meta]')?.textContent ?? ''
}

function memberMachine(target: RuntimeClientTarget | null, host: TeamHost): string {
  readTarget = target
  const card = { paneKey: 'remote:ctx_1', name: 'Bramble', host, status: 'working' }
  const view = mount(
    <AgentHomeNowRow
      card={card as unknown as TeamMemberCard}
      doing={{ text: '', asks: false }}
      now={0}
    />
  )
  return view.querySelector('[data-agent-home-machine]')?.textContent ?? ''
}

// ORCA-1833: a paired server publishes its own sessions as local, and the client read them as itself.
describe('Home names the machine an agent of a read team runs on', () => {
  it('names the paired server for its lead, not this computer', () => {
    const meta = leadMeta(PAIRED)
    expect(meta).toBe('orca-1833 · m1')
    expect(meta).not.toContain(teamLocalHostLabel())
  })

  it('names a paired server whose saved name is blank by its host label (review N2)', () => {
    useAppStore.setState({ runtimeEnvironments: [{ id: 'env-m1', name: '  ' }] as never })
    const label = hostDisplayLabel('runtime:env-m1')
    expect(label.trim()).not.toBe('')
    expect(leadMeta(PAIRED)).toBe(`orca-1833 · ${label}`)
  })

  it('still names this computer for a lead of a team read here', () => {
    expect(leadMeta(LOCAL)).toBe(`orca-1833 · ${teamLocalHostLabel()}`)
    expect(leadMeta(null)).toBe(`orca-1833 · ${teamLocalHostLabel()}`)
  })

  it('names the paired server for a member that runs on it', () => {
    expect(memberMachine(PAIRED, { kind: 'local' })).toBe('m1')
  })

  it("names a third machine for a paired server's member that runs there", () => {
    const m2: TeamHost = { kind: 'remote', name: 'm2', environmentId: 'env-m2', reachable: true }
    expect(memberMachine(PAIRED, m2)).toBe('m2')
  })
})

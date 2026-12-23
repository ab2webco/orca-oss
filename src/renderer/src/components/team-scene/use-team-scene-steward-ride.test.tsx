// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import {
  teamSceneFloorsOf,
  type TeamSceneFloor
} from '../../../../shared/team-scene/team-scene-floors'
import { useTeamSceneStewardRide } from './use-team-scene-steward-ride'

// ORCA-1692 review F2 (b3dabe2): with the lead's floor not drawn, its frames never end the round,
// so each move there held the next guest ride for the whole 40 s limit.
const local: TeamHost = { kind: 'local' }
const gpu: TeamHost = { kind: 'remote', name: 'gpu', environmentId: 'env-gpu', reachable: true }
const card = (paneKey: string, host: TeamHost, at: number) =>
  ({
    paneKey,
    host,
    steward: { steps: [{ at, applied: true, lift: 'raise' }] }
  }) as unknown as TeamMemberCard
const lead = { host: local, name: 'Lead', status: 'working', condition: 'working' }
const team = (peach: number, yoshi: number): TeamSceneFloor[] =>
  teamSceneFloorsOf({
    lead,
    members: [card('peach', local, peach), card('yoshi', gpu, yoshi)],
    machines: null
  } as unknown as Parameters<typeof teamSceneFloorsOf>[0])

type Props = { floors: TeamSceneFloor[]; unseen: boolean }
function Harness({ floors, unseen }: Props): React.JSX.Element {
  const { call } = useTeamSceneStewardRide(floors, false, unseen)
  return <span data-on={call ? (call.floor === '' ? 'home' : 'guest') : 'none'} />
}

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  vi.useRealTimers()
})

async function building(unseen: boolean) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const host = document.createElement('div')
  const root = createRoot(host)
  roots.push(root)
  const render = (props: Props) => act(async () => root.render(<Harness {...props} />))
  await render({ floors: team(1, 1), unseen })
  return {
    render,
    on: () => host.querySelector('span')!.getAttribute('data-on'),
    wait: (ms: number) => act(async () => void vi.advanceTimersByTime(ms))
  }
}

describe("the building's steward with the lead's floor not drawn", () => {
  it("counts the lead floor's move told at once and rides to the waiting guest", async () => {
    const b = await building(true)
    await b.render({ floors: team(2, 2), unseen: true })
    expect(b.on()).toBe('guest')
  })

  it('moves on to the guest once the lead floor is scrolled away mid-call', async () => {
    const b = await building(false)
    await b.render({ floors: team(2, 2), unseen: false })
    expect(b.on()).toBe('home')
    await b.wait(1000)
    expect(b.on()).toBe('home')
    await b.render({ floors: team(2, 2), unseen: true })
    expect(b.on()).toBe('guest')
  })
})

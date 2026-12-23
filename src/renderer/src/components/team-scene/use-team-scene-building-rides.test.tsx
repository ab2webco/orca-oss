// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import {
  teamSceneFloorsOf,
  teamSceneRideOf,
  type TeamSceneFloor
} from '../../../../shared/team-scene/team-scene-floors'
import { useTeamSceneBuildingRides } from './use-team-scene-building-rides'

// ORCA-1692 review F1 (d2655cf): the car was handed on from the legs before the step, so a rider
// refused while the other was out was never asked again once every leg was home.
const local: TeamHost = { kind: 'local' }
const remote = (name: string): TeamHost => ({
  kind: 'remote',
  name,
  environmentId: `env-${name}`,
  reachable: true
})
type Member = { key: string; host: TeamHost; asks: boolean; moved: number }
const lead = { host: local, name: 'Lead', status: 'working', condition: 'working' }
const floorsOf = (members: Member[]): TeamSceneFloor[] =>
  teamSceneFloorsOf({
    lead,
    members: members.map(
      (m) =>
        ({
          paneKey: m.key,
          host: m.host,
          needsYou: m.asks,
          steward: { steps: [{ at: m.moved, applied: true, lift: 'raise' }] }
        }) as unknown as TeamMemberCard
    ),
    machines: null
  } as unknown as Parameters<typeof teamSceneFloorsOf>[0])

type Props = { floors: TeamSceneFloor[]; hidden: ReadonlySet<string> }
type Seen = ReturnType<typeof useTeamSceneBuildingRides>
let seen: Seen | null = null
function Harness({ floors, hidden }: Props): React.JSX.Element {
  const leadFloor = floors.find((f) => f.lead)?.key ?? ''
  seen = useTeamSceneBuildingRides({
    floors,
    advisorFloor: null,
    reducedMotion: false,
    hidden,
    homeUnseen: hidden.has(leadFloor)
  })
  return <span />
}

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  seen = null
  vi.useRealTimers()
})

/**
 * The building around the hooks: each floor's world walks a rider to the car in two seconds,
 * boards the steward a few seconds after it stands by its member, and ends a home round a moment
 * after it starts, as its frames do.
 */
async function building(members: Member[], hidden: ReadonlySet<string> = new Set()) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(1_794_455_699_149)
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  let props: Props = { floors: floorsOf(members), hidden }
  await act(async () => root.render(<Harness {...props} />))
  let thereFor = 0
  let homeFor = 0
  const walking = { lead: 0, advisor: 0, steward: 0 }
  const second = async () => {
    await act(async () => void vi.advanceTimersByTime(1000))
    const s = seen!
    thereFor = s.legs.steward.stage === 'there' ? thereFor + 1 : 0
    homeFor = s.steward.call?.floor === s.leadFloor ? homeFor + 1 : 0
    for (const rider of ['lead', 'steward'] as const) {
      const stage = s.legs[rider].stage
      walking[rider] = stage === 'out' || stage === 'back' ? walking[rider] + 1 : 0
      if (walking[rider] === 2) {
        await act(async () => s.onBoarded(rider))
      }
    }
    if (thereFor === 3) {
      await act(async () => s.onBoarded('steward'))
    }
    if (homeFor === 2) {
      await act(async () => s.steward.homeDone())
    }
  }
  return {
    read: async (next: Member[], hide: ReadonlySet<string> = props.hidden) => {
      props = { floors: floorsOf(next), hidden: hide }
      await act(async () => root.render(<Harness {...props} />))
    },
    wait: async (seconds: number) => {
      for (let i = 0; i < seconds; i++) {
        await second()
      }
    },
    state: () => {
      const s = seen!
      return `lead=${s.legs.lead.stage} steward=${s.legs.steward.stage} call=${s.steward.call?.floor ?? '-'}`
    },
    asked: () => teamSceneRideOf(props.floors)
  }
}

const gpu = remote('gpu')
const team = (over: Partial<Record<string, Partial<Member>>> = {}): Member[] =>
  [
    { key: 'peach', host: local, asks: false, moved: 1 },
    { key: 'y1', host: gpu, asks: false, moved: 1 },
    { key: 'y2', host: gpu, asks: false, moved: 1 }
  ].map((m) => ({ ...m, ...over[m.key] }))

describe("the building's car, shared by the lead and the steward", () => {
  it('hands the car to the steward once the lead is home from its ride', async () => {
    const b = await building(team())
    await b.read(team({ y1: { asks: true } }))
    await b.wait(20)
    expect(b.state()).toBe('lead=there steward=home call=-')
    await b.read(team({ y1: { asks: true }, y2: { moved: 2 } }))
    await b.wait(2)
    expect(b.state()).toBe('lead=there steward=home call=gpu')
    await b.read(team({ y2: { moved: 2 } }))
    await b.wait(300)
    expect(b.state()).toBe('lead=home steward=home call=-')
  })

  it('hands the car to the lead once the steward is home from its ride', async () => {
    const b = await building(team())
    await b.read(team({ y2: { moved: 2 } }))
    await b.wait(1)
    expect(b.state()).toMatch(/steward=(out|travel)/)
    await b.read(team({ y1: { asks: true }, y2: { moved: 2 } }))
    await b.wait(300)
    expect(b.state()).toBe('lead=there steward=home call=-')
  })
})

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296
}

describe("the building's rides over seeded runs", () => {
  it('settles once reads stop: the lead by any open ask, then every leg home and no call waiting', async () => {
    const hosts = [local, remote('h1'), remote('h2'), remote('h3')]
    const broke: string[] = []
    for (let seed = 1; seed <= 40; seed++) {
      const rand = random(seed)
      let members: Member[] = hosts.flatMap((host, h) =>
        [0, 1].map((i) => ({ key: `m${h}${i}`, host, asks: false, moved: 1 }))
      )
      const b = await building(members)
      for (let read = 0; read < 25; read++) {
        members = members.map((m) => {
          const roll = rand()
          if (roll < 0.12) {
            return { ...m, moved: m.moved + 1 }
          }
          if (roll < 0.2 && m.host !== local) {
            return { ...m, asks: !m.asks }
          }
          return m
        })
        const hide = new Set(rand() < 0.3 ? ['', 'h1', 'h2', 'h3'].filter(() => rand() < 0.5) : [])
        await b.read(members, hide)
        await b.wait(Math.floor(rand() * 12))
      }
      await b.wait(300)
      const asked = b.asked()
      // Why the calls may wait here: one car, and the lead holds it while it stands by an ask.
      const parked = 'lead=there steward=home'
      if (asked ? !b.state().startsWith(parked) : b.state() !== 'lead=home steward=home call=-') {
        broke.push(`seed ${seed}: ${b.state()}, ask ${asked?.floor ?? 'none'}`)
      } else if (
        asked &&
        seen!.legs.lead.stage === 'there' &&
        seen!.legs.lead.away !== asked.floor
      ) {
        broke.push(`seed ${seed}: lead on ${seen!.legs.lead.away}, ask on ${asked.floor}`)
      }
      await b.read(members.map((m) => ({ ...m, asks: false })))
      await b.wait(300)
      if (b.state() !== 'lead=home steward=home call=-') {
        broke.push(`seed ${seed} once every ask is answered: ${b.state()}`)
      }
      await act(async () => roots.pop()!.unmount())
      vi.useRealTimers()
    }
    expect(broke).toEqual([])
  }, 120_000)
})

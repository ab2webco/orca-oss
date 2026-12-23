import { describe, expect, it } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../team-panel-model-types'
import { office3dCabFloorAt } from './team-office3d-elevator'
import { teamOffice3dLayoutOf, type Office3dLayout } from './team-office3d-layout'
import { office3dStewardDue } from './team-office3d-steward-traffic'
import { office3dTraffic, office3dTrafficRead, type Office3dTraffic } from './team-office3d-traffic'
import { office3dWalkerAt, type Office3dRound } from './team-office3d-walkers'
import type { TeamSceneFloor } from './team-scene-floors'
import type { TeamSceneInput, TeamSceneMemberInput } from './team-scene-types'

// ORCA-1692 review: seeded short runs of joins, red CI, steward moves, floors coming and going and
// every pace, checking the building's rules after every read and every frame between them.

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296
}

type Member = { key: string; floor: string; red: boolean; moved: number }
const HOSTS = ['', 'm1', 'm2']
const PACES = ['normal', 'fast', 'direct']

const host = (name: string): TeamHost =>
  name ? { kind: 'remote', name, environmentId: `env-${name}`, reachable: true } : { kind: 'local' }

const layoutOf = (members: Member[], floors: string[]): Office3dLayout =>
  teamOffice3dLayoutOf(
    floors.map((key): TeamSceneFloor => {
      const keys = members.filter((m) => m.floor === key).map((m) => m.key)
      return {
        key,
        host: host(key),
        members: keys.map((paneKey) => ({ paneKey }) as unknown as TeamMemberCard),
        cap: 5,
        running: keys.length,
        reachable: true,
        lead: key === '',
        taken: 0,
        free: 5 - keys.length
      }
    }),
    { leadAdvisor: false, steward: true }
  )

const inputOf = (members: Member[]): TeamSceneInput => ({
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  steward: true,
  members: members.map(
    (m): TeamSceneMemberInput => ({
      key: m.key,
      name: m.key,
      characterKey: null,
      activity: 'working',
      reportId: null,
      mergedPr: null,
      site: { stage: 1, broken: false },
      ...(m.red ? { ci: 'failure' as const } : {}),
      ...(m.moved
        ? { steward: { at: m.moved, lift: 'raise' as const, to: 'Opus', moment: 'editing' } }
        : {})
    })
  )
})

const walkers = (traffic: Office3dTraffic): Office3dRound[] => [
  ...(traffic.lead ? [traffic.lead] : []),
  ...(traffic.steward ? [traffic.steward] : []),
  ...[...traffic.members.values()].map((m) => m.plan)
]

/** The building's rules at `now`; a broken one is returned as a sentence. */
function broken(traffic: Office3dTraffic, now: number): string[] {
  const out: string[] = []
  const rides = traffic.cab!.rides
  for (let i = 1; i < rides.length; i++) {
    // A ride already over is never drawn again, whatever floor it was renumbered to.
    if (rides[i]!.end > now && rides[i]!.from !== rides[i - 1]!.to) {
      out.push(`ride ${i} leaves ${rides[i]!.from} after arriving at ${rides[i - 1]!.to}`)
    }
  }
  const ridden = walkers(traffic).flatMap((w) => w.steps.filter((s) => s.kind === 'ride'))
  for (const r of rides) {
    // A ride cut short by a floor change keeps its riders' steps from where they boarded.
    const near = (s: (typeof ridden)[number]) =>
      s.start <= r.start + 1e-6 && Math.abs(s.start + s.dur - r.end) < 1e-6
    // A ride to its own floor only holds the doors open for whoever is stepping out.
    const holds = r.from === r.to
    if ((r.riders ?? 0) > 0 && r.end > now && !holds && !ridden.some(near)) {
      out.push(`ride at ${r.start.toFixed(2)} has riders and nobody in it`)
    }
  }
  if (traffic.stewardWaiting.length > 3) {
    out.push(`${traffic.stewardWaiting.length} steward visits wait`)
  }
  return out
}

/** Where `round` was at each past frame, to see that a read changes nothing already drawn. */
const pastOf = (round: Office3dRound | null, from: number, to: number): string[] => {
  const out: string[] = []
  for (let t = from; round && t <= to + 1e-9; t += 0.25) {
    // Why skipped: with no step laid out the actor seats it at its desk, whatever this returns.
    if (!round.steps.some((s) => t >= s.start && t < s.start + s.dur)) {
      continue
    }
    const at = office3dWalkerAt(round, t)
    out.push(`${t.toFixed(2)} ${at.floor.toFixed(3)} ${at.at[0].toFixed(3)} ${at.at[1].toFixed(3)}`)
  }
  return out
}

/** Each walker's last 8 s, by who it is. */
const drawnOf = (traffic: Office3dTraffic, now: number): Map<string, string[]> =>
  new Map([
    ['lead', pastOf(traffic.lead, now - 8, now)],
    ['steward', pastOf(traffic.steward, now - 8, now)],
    ...[...traffic.members].map(([key, m]): [string, string[]] => [
      key,
      pastOf(m.plan, now - 8, now)
    ])
  ])

/** The closest the lead and the steward stand while both talk, every 50 ms of [from, to). */
function closestTalking(traffic: Office3dTraffic, from: number, to: number): number {
  let closest = Infinity
  for (let t = from; traffic.lead && traffic.steward && t < to; t += 0.05) {
    const a = office3dWalkerAt(traffic.lead, t)
    const b = office3dWalkerAt(traffic.steward, t)
    if (a.pose === 'talk' && b.pose === 'talk' && Math.round(a.floor) === Math.round(b.floor)) {
      closest = Math.min(closest, Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]))
    }
  }
  return closest
}

/** One short run; the rules it broke, each with the step it broke them at. */
function run(seed: number): string[] {
  const rand = random(seed)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!
  const pace = pick(PACES)
  let floors = ['']
  let members: Member[] = [{ key: 'k0', floor: '', red: false, moved: 0 }]
  let made = 1
  const traffic = office3dTraffic()
  let layout = layoutOf(members, floors)
  let now = 0
  office3dTrafficRead(traffic, layout, inputOf(members), now, pace)
  const found: string[] = []
  let drawn = 0
  for (let read = 0; read < 10; read++) {
    const next = now + 0.5 + rand() * 12
    // The frames between two reads, where a waiting visit may start.
    for (let t = now + 0.25; t < next; t += 0.25) {
      office3dStewardDue(traffic, layout, t, pace)
      found.push(...broken(traffic, t).map((b) => `frame ${t.toFixed(2)}: ${b}`))
    }
    now = next
    const roll = rand()
    let refloor = false
    if (roll < 0.25 && members.length < 9) {
      const floor = pick(floors)
      if (members.filter((m) => m.floor === floor).length < 5) {
        members = [...members, { key: `k${made++}`, floor, red: false, moved: 0 }]
      }
    } else if (roll < 0.45 && members.length > 0) {
      const m = pick(members)
      members = members.map((x) => (x === m ? { ...x, red: !x.red } : x))
    } else if (roll < 0.85 && members.length > 0) {
      const moved = new Set(members.filter(() => rand() < 0.4).map((m) => m.key))
      moved.add(pick(members).key)
      members = members.map((x) => (moved.has(x.key) ? { ...x, moved: now } : x))
    } else {
      const other = pick(HOSTS.slice(1))
      refloor = true
      if (floors.includes(other)) {
        floors = floors.filter((f) => f !== other)
        members = members.filter((m) => m.floor !== other)
      } else {
        floors = [...floors, other]
        members = [...members, { key: `k${made++}`, floor: other, red: false, moved: 0 }]
      }
    }
    const before = drawnOf(traffic, now)
    // Why before the read: after a floor change, a past talk on a floor gone reads as one below.
    const closest = closestTalking(traffic, drawn, now)
    if (closest <= 1.2) {
      found.push(`by ${now.toFixed(2)}: lead and steward ${closest.toFixed(2)} apart, both talking`)
    }
    drawn = now
    layout = layoutOf(members, floors)
    office3dTrafficRead(traffic, layout, inputOf(members), now, pace)
    const kind = refloor ? 'floors' : roll < 0.25 ? 'join' : roll < 0.45 ? 'ci' : 'moves'
    const after = drawnOf(traffic, now)
    for (const [who, was] of refloor ? [] : before) {
      const is = after.get(who)
      const i = is ? was.findIndex((x, j) => x !== is[j]) : -1
      if (is && i !== -1) {
        found.push(`read ${read} (${kind}): ${who} drawn at ${was[i]} now at ${is[i]}`)
      }
    }
    found.push(
      ...broken(traffic, now).map((b) => `read ${read} (${kind}) at ${now.toFixed(2)}: ${b}`)
    )
  }
  for (let t = now + 0.25; t < now + 240; t += 0.25) {
    office3dStewardDue(traffic, layout, t, pace)
  }
  found.push(...broken(traffic, now + 240).map((b) => `after: ${b}`))
  const closest = closestTalking(traffic, drawn, now + 240)
  if (closest <= 1.2) {
    found.push(`after: lead and steward ${closest.toFixed(2)} apart, both talking`)
  }
  return found.slice(0, 1).map((f) => `seed ${seed} (${pace}) ${f}`)
}

describe('the 3D Office traffic over random short runs', () => {
  it('keeps the cab whole, every ride walked, the lead and the steward apart and the past fixed', () => {
    const found = Array.from({ length: 300 }, (_, seed) => run(seed + 1)).flat()
    expect(found.slice(0, 20)).toEqual([])
  })
})

// Review F2: the floor change planned the leave and the members read planned it again, so the
// cab rode with riders booked and nobody in it.
describe('the 3D Office lift when the floor members ride to goes away', () => {
  /** Rides to come whose booked riders are not the walkers in them, as sentences. */
  const miscounted = (traffic: Office3dTraffic, now: number): string[] => {
    const ridden = walkers(traffic).flatMap((w) => w.steps.filter((s) => s.kind === 'ride'))
    return traffic.cab!.rides.flatMap((r) => {
      const riders = ridden.filter(
        (s) => s.start <= r.start + 1e-6 && Math.abs(s.start + s.dur - r.end) < 1e-6
      ).length
      const booked = r.riders ?? 0
      return r.end > now && r.from !== r.to && booked !== riders
        ? [`ride at ${r.start.toFixed(2)} booked for ${booked}, ${riders} in it`]
        : []
    })
  }

  it('books one trip out for each: every ride carries the riders booked on it', () => {
    for (const pace of ['normal', 'fast']) {
      let members: Member[] = [{ key: 'k0', floor: '', red: false, moved: 0 }]
      let floors = ['', 'm2']
      const traffic = office3dTraffic()
      const read = (now: number) =>
        office3dTrafficRead(traffic, layoutOf(members, floors), inputOf(members), now, pace)
      read(0)
      members = [
        ...members,
        ...['k2', 'k3'].map((key) => ({ key, floor: 'm2', red: false, moved: 0 }))
      ]
      read(1)
      const ride = traffic.members.get('k2')!.plan.steps.find((s) => s.kind === 'ride')!
      const now = ride.start + ride.dur / 4
      floors = ['']
      members = members.filter((m) => m.floor !== 'm2')
      read(now)
      expect([...broken(traffic, now), ...miscounted(traffic, now)], pace).toEqual([])
    }
  })
})

describe('the 3D Office lift while the steward has visits waiting', () => {
  it('the sequence measured on review: the drawn cab never jumps a storey', () => {
    let members: Member[] = [
      ...['d', 'e'].map((key) => ({ key, floor: 'm0', red: false, moved: 0 })),
      ...['a', 'b', 'c'].map((key) => ({ key, floor: '', red: false, moved: 0 })),
      ...['f', 'g', 'h'].map((key) => ({ key, floor: 'm2', red: false, moved: 0 }))
    ]
    const floors = ['m0', '', 'm2']
    const traffic = office3dTraffic()
    const read = (now: number) =>
      office3dTrafficRead(traffic, layoutOf(members, floors), inputOf(members), now, 'normal')
    const moved = (keys: string[], now: number) =>
      (members = members.map((m) => (keys.includes(m.key) ? { ...m, moved: now } : m)))
    read(0)
    expect(layoutOf(members, floors).floors.map((f) => f.key)).toEqual(['@lobby', 'm0', '', 'm2'])
    moved(['f'], 1)
    read(1)
    members = [...members, { key: 'i', floor: 'm2', red: false, moved: 0 }]
    moved(['g'], 2)
    read(2)
    read(4)
    moved(['a'], 5)
    read(5)
    const layout = layoutOf(members, floors)
    let jump = 0
    let was = office3dCabFloorAt(traffic.cab!, 5)
    for (let t = 5; t < 240; t += 0.05) {
      office3dStewardDue(traffic, layout, t, 'normal')
      const at = office3dCabFloorAt(traffic.cab!, t)
      jump = Math.max(jump, Math.abs(at - was))
      was = at
    }
    expect(broken(traffic, 240)).toEqual([])
    expect(jump).toBeLessThan(0.2)
  })
})

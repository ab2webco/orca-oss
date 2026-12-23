import { describe, expect, it } from 'vitest'
import {
  createBuildingRun,
  LOCAL,
  remoteHost,
  stewardedCard as card
} from './team-scene-building-steward-test-harness'

// ORCA-1692 review F1, F2: the building's call list is the only queue; a guest floor tells only
// the moves its ride brought, one ride per floor, the latest move per member.
const gpu = remoteHost('gpu')
const hosts = ['h1', 'h2', 'h3', 'h4'].map(remoteHost)

describe("the 2D building's steward with the real director on each floor", () => {
  it('two members on one guest floor moved in one read: one ride tells both, and none rides empty', () => {
    const b = createBuildingRun([card('p', LOCAL, 1), card('a', gpu, 1), card('b', gpu, 1)])
    b.run(1)
    b.read([card('p', LOCAL, 1), card('a', gpu, 3), card('b', gpu, 5)])
    b.run(60)
    expect(b.rides.map((r) => r.told)).toEqual([2])
    expect(b.tells.map((t) => `${t.key}@${t.at}`).sort()).toEqual(['a@3', 'b@5'])
  })

  it('a member raised and then lowered over two reads is told each move once, never on an empty ride', () => {
    const b = createBuildingRun([card('p', LOCAL, 1), card('a', gpu, 1)])
    b.run(1)
    b.read([card('p', LOCAL, 1), card('a', gpu, 3)])
    b.run(0.5)
    b.read([card('p', LOCAL, 1), card('a', gpu, 4)])
    b.run(80)
    expect(b.rides.every((r) => r.told > 0)).toBe(true)
    const told = b.tells.map((t) => `${t.key}@${t.at}`)
    expect(new Set(told).size).toBe(told.length)
  })

  it('a move the building dropped while the steward was out is never replayed on a later visit', () => {
    const at = (moves: Record<string, number>) => [
      card('p', LOCAL, 1),
      ...hosts.map((h, i) => card(`m${i + 1}`, h, moves[`m${i + 1}`] ?? 1))
    ]
    const b = createBuildingRun(at({}))
    b.run(1)
    b.read(at({ m1: 3 }))
    b.run(0.2)
    // While it rides to m1: m2 then m3, m4 and a second move of m1 wait, so m2's call is dropped.
    b.read(at({ m1: 3, m2: 5 }))
    b.read(at({ m1: 3, m2: 5, m3: 7 }))
    b.read(at({ m1: 3, m2: 5, m3: 7, m4: 9 }))
    b.read(at({ m1: 11, m2: 5, m3: 7, m4: 9 }))
    b.run(200)
    b.read(at({ m1: 11, m2: 13, m3: 7, m4: 9 }))
    b.run(80)
    const onM2 = b.tells.filter((t) => t.key === 'm2').map((t) => t.at)
    expect(onM2).toEqual([13])
    for (const ride of b.rides) {
      const told = b.tells.filter((t) => t.ride === b.rides.indexOf(ride))
      expect(told.every((t) => ride.called.includes(`${t.key}@${t.at}`))).toBe(true)
    }
  })
})

// Review F2: a move on the lead's own floor waited behind every guest ride; and the reverse, a
// stream of moves there must not keep a waiting guest call home.
describe("the 2D building's steward, its own floor and the rides", () => {
  const team = (moves: Record<string, number>) => [
    card('p', LOCAL, moves.p ?? 1),
    card('q', LOCAL, moves.q ?? 1),
    ...hosts.slice(0, 3).map((h, i) => card(`m${i + 1}`, h, moves[`m${i + 1}`] ?? 1))
  ]

  it('tells a move on its own floor once home, before the next guest ride', () => {
    const moves: Record<string, number> = {}
    const b = createBuildingRun(team(moves))
    b.run(1)
    b.read(team(Object.assign(moves, { m1: 3 })))
    b.run(0.5)
    b.read(team(Object.assign(moves, { p: 4 })))
    for (let i = 0; i < 14; i++) {
      b.run(20)
      b.read(team(Object.assign(moves, { [`m${(i % 3) + 1}`]: 5 + i })))
    }
    b.run(120)
    const own = b.tells.find((t) => t.key === 'p' && t.at === 4)
    expect(own?.ride).toBeNull()
    expect(b.rides.filter((r) => r.at < own!.when).map((r) => r.called)).toEqual([['m1@3']])
  })

  it('sets out on a waiting guest call after one round on its own floor, whatever moves there', () => {
    const moves: Record<string, number> = {}
    const b = createBuildingRun(team(moves))
    b.run(1)
    b.read(team(Object.assign(moves, { p: 3 })))
    b.run(0.5)
    b.read(team(Object.assign(moves, { m1: 4 })))
    for (let i = 0; i < 24; i++) {
      b.run(5)
      b.read(team(Object.assign(moves, { [i % 2 ? 'p' : 'q']: 5 + i })))
    }
    b.run(120)
    const ride = b.rides.find((r) => r.called.includes('m1@4'))
    const home = b.tells.filter((t) => t.ride === null && t.when < ride!.at)
    expect(home.map((t) => `${t.key}@${t.at}`)).toEqual(['p@3'])
    expect(b.tells.filter((t) => t.ride === null).length).toBeGreaterThan(1)
  })
})

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296
}

/** A seeded run of steward moves on the lead's floor and three guest floors; what broke, if any. */
function seeded(seed: number): string[] {
  const rand = random(seed)
  const keys = ['p', 'q', 'a', 'b', 'c', 'd', 'e', 'f']
  const hostOf = (i: number) => (i < 2 ? LOCAL : hosts[Math.floor((i - 2) / 2)]!)
  const moves = keys.map(() => 1)
  let at = 1
  const cards = () => keys.map((k, i) => card(k, hostOf(i), moves[i]!))
  const b = createBuildingRun(cards())
  for (let read = 0; read < 12; read++) {
    b.run(rand() < 0.5 ? 0.3 + rand() * 2 : 4 + rand() * 20)
    for (let n = Math.floor(rand() * 3); n >= 0; n--) {
      moves[Math.floor(rand() * keys.length)] = ++at
    }
    b.read(cards())
  }
  b.run(120)
  const told = b.tells.map((t) => `${t.key}@${t.at}`)
  const twice = told.filter((one, i) => told.indexOf(one) !== i)
  const empty = b.rides.findIndex((r) => r.told === 0)
  const stale = b.tells.find(
    (t) => t.ride !== null && !b.rides[t.ride]!.called.includes(`${t.key}@${t.at}`)
  )
  return [
    ...(twice.length ? [`seed ${seed}: told twice ${twice.join(', ')}`] : []),
    ...(empty !== -1
      ? [`seed ${seed}: ride ${empty} to ${b.rides[empty]!.floor} told nobody`]
      : []),
    ...(stale ? [`seed ${seed}: told ${stale.key}@${stale.at}, not in its ride's call`] : [])
  ]
}

describe("the 2D building's steward, seeded runs", () => {
  it('tells each applied move at most once, never rides empty, and tells only its call', () => {
    const broke = Array.from({ length: 40 }, (_, i) => seeded(i + 1)).flat()
    expect(broke).toEqual([])
  })
})

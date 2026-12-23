import type { GameMemberSteward } from '../../../src/shared/orchestrator-game-member-steward'
import type { SeededMember } from './team-office-seed'

// The team the scene-visit specs seed (ORCA-1692): Mario and Peach here, Yoshi on gpu-box.
export const haiku = { model: 'claude-haiku-5-5', effort: 'low' }
export const sonnet = { model: 'claude-sonnet-5-5', effort: 'medium' }
export const opus = { model: 'claude-opus-5-5', effort: 'high' }
export const stewardOf = (session: string, moves: [number, typeof sonnet, typeof sonnet][]) =>
  ({
    session,
    ticket: 'ORCA-403',
    ...moves.at(-1)![2],
    phase: 'implement',
    plan: 'plan',
    standDown: null,
    pinned: { model: false, effort: false },
    stepsSeen: moves.length,
    decisions: moves.map(([at, from, to]) => ({
      at,
      moment: 'edit',
      phase: 'implement',
      from,
      to,
      applied: true,
      source: 'plan',
      why: 'plan'
    }))
  }) as GameMemberSteward
export const T0 = Date.UTC(2026, 10, 17, 12)
// Why so long: the owner asked that the lead's whole line read with a long member name too.
// The scene says the character, the part before " · ", so that part is the 31-character name.
export const LONG_CHARACTER = 'Bartholomew-Maximiliano-Ignatio'
export const LONG = `${LONG_CHARACTER} · ORCA-499 Code`
export const base = (): SeededMember[] => [
  { name: 'Mario · ORCA-401 Code', state: 'working', review: 'open' },
  {
    name: 'Peach · ORCA-403 Code',
    state: 'working',
    steward: stewardOf('s-peach', [[T0, haiku, sonnet]])
  },
  {
    name: 'Yoshi · ORCA-404 Code',
    state: 'working',
    host: 'gpu-box',
    steward: stewardOf('s-yoshi', [[T0, haiku, sonnet]])
  }
]

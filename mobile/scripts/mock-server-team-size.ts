import { createHash } from 'node:crypto'
import type { GameAgent } from '../../src/shared/orchestrator-game-state'
import { loadOrCreateMockServerKeyPair } from './mock-server-key-pair'
import { MOCK_MEMBER_TAB_TERMINAL } from './mock-server-session-tabs-fixture'

// MOCK_MEMBERS=1 keeps one member; MOCK_MEMBERS=13 adds seven more, five on other hosts.
// Why this host's own key: the phone is paired with the mock, so 'iMac' members open through it (ORCA-1673).
const pairedFingerprint = (): string =>
  createHash('sha256')
    .update(
      Buffer.from(
        loadOrCreateMockServerKeyPair(process.env.MOCK_SERVER_KEY_FILE, { warn: () => {} })
          .publicKey
      )
    )
    .digest('base64url')

const onHost = (i: number, worktreeId: string): Partial<GameAgent> =>
  i < 3
    ? {
        remote: { host: 'iMac', stateKnown: true, peerFingerprint: pairedFingerprint() },
        terminalHandle:
          i === 0 && process.env.MOCK_MEMBER_TAB === '1' ? MOCK_MEMBER_TAB_TERMINAL : 'term-1',
        worktree: { id: worktreeId, branch: 'main', displayName: 'orca-oss' }
      }
    : {
        // Why two: koombea answers but the phone is not paired with it; the build box is offline too.
        remote:
          i === 3
            ? { host: 'koombea', stateKnown: true, peerFingerprint: 'unpaired-koombea' }
            : { host: 'build-box-linux-02', stateKnown: false, peerFingerprint: 'unpaired-box' },
        terminalHandle: `term-unpaired-${i}`
      }

type MemberOf = (
  paneKey: string,
  name: string,
  state: GameAgent['state'],
  extra: Partial<GameAgent>
) => GameAgent

export const sizedMembers = (
  defaults: GameAgent[],
  member: MemberOf,
  worktreeId: string
): GameAgent[] =>
  process.env.MOCK_MEMBERS === '1'
    ? defaults.slice(0, 1)
    : process.env.MOCK_MEMBERS === '13'
      ? defaults
          // Why: the default iMac member joins its paired teammates, so the whole iMac group opens.
          .map((one) => (one.remote?.host === 'iMac' ? { ...one, ...onHost(1, worktreeId) } : one))
          .concat(
            ['Ivo', 'Lena', 'Mateo', 'Sol', 'Tavi', 'Uma', 'Wes'].map((name, i) =>
              member(
                `tab-${30 + i}:a`,
                name,
                i % 3 === 0 ? 'working' : 'idle',
                // Why: three on the paired iMac, one on unpaired koombea, one on the unreachable box.
                i < 5 ? onHost(i, worktreeId) : {}
              )
            )
          )
      : defaults

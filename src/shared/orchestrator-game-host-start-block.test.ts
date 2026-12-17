import { describe, expect, it } from 'vitest'
import type { GameEvent } from './orchestrator-game-events'
import {
  GAME_HOST_START_BLOCK_TTL_MS,
  gameHostStartBlockRefusalOf,
  gameHostStartBlockSkipOf,
  gameHostStartBlocksOf
} from './orchestrator-game-host-start-block'

const NOW = Date.parse('2026-12-16T21:00:00.000Z')

const BLOCKED =
  'member ctx_05a06dbf25a3 start failed: Agent startup blocked: claude-folder-trust-prompt. Claude Code is asking whether to trust this folder. Run claude once in that folder on this host, accept the trust prompt, then launch again.\nRemoved the worktree it created on m1.'

const start = (
  at: string,
  kind: 'claimed' | 'failed',
  text: string,
  host: string | undefined = 'm1',
  ticket = 'ORCA-1785'
): GameEvent => ({ at, kind, ticket, text, by: 'lead', ...(host ? { host } : {}) })

describe('gameHostStartBlocksOf (ORCA-1798)', () => {
  it('blocks a paired host whose last member start stopped at agent startup', () => {
    const blocks = gameHostStartBlocksOf(
      [
        start('2026-12-16T18:02:11.000Z', 'claimed', 'member ctx_1 [ready] claude'),
        start('2026-12-16T20:41:42.000Z', 'failed', BLOCKED)
      ],
      NOW
    )

    expect(blocks.get('m1')).toEqual({
      host: 'm1',
      at: '2026-12-16T20:41:42.000Z',
      expiresAt: '2026-12-16T21:11:42.000Z',
      ticket: 'ORCA-1785',
      text: BLOCKED
    })
  })

  it('clears the block once a later start there goes through, in whatever order the board lists them', () => {
    const blocks = gameHostStartBlocksOf(
      [
        start(
          '2026-12-16T22:05:31.000Z',
          'claimed',
          'member ctx_e7 [ready] claude',
          'm1',
          'ORCA-1798'
        ),
        start('2026-12-16T20:41:42.000Z', 'failed', BLOCKED)
      ],
      NOW
    )

    expect(blocks.has('m1')).toBe(false)
  })

  it('keeps each host apart, and ignores starts without a host and failures that were not startup prompts', () => {
    const blocks = gameHostStartBlocksOf(
      [
        start('2026-12-16T20:39:24.000Z', 'failed', BLOCKED, 'imac'),
        start('2026-12-16T20:00:00.000Z', 'failed', BLOCKED, undefined),
        start(
          '2026-12-16T20:10:00.000Z',
          'failed',
          'member ctx_2 start failed: branch exists',
          'm1'
        ),
        start('2026-12-16T20:20:00.000Z', 'claimed', 'member ctx_3 [ready] claude', 'mini')
      ],
      NOW
    )

    expect([...blocks.keys()]).toEqual(['imac'])
  })

  // Why: a queued or outcome_unknown start never reached the agent, so it says nothing about the host.
  it('keeps the block through a later claim that did not reach ready', () => {
    const blocks = gameHostStartBlocksOf(
      [
        start('2026-12-16T20:41:42.000Z', 'failed', BLOCKED),
        start('2026-12-16T20:50:00.000Z', 'claimed', 'member ctx_4 [queued] claude'),
        start('2026-12-16T20:51:00.000Z', 'claimed', 'member ctx_5 [outcome_unknown] claude')
      ],
      NOW
    )

    expect(blocks.has('m1')).toBe(true)
  })

  it('lets a block expire after its window, so a host fixed by hand comes back by itself', () => {
    const events = [start('2026-12-16T20:41:42.000Z', 'failed', BLOCKED)]
    const expires = Date.parse('2026-12-16T20:41:42.000Z') + GAME_HOST_START_BLOCK_TTL_MS

    expect(GAME_HOST_START_BLOCK_TTL_MS).toBe(30 * 60_000)
    expect(gameHostStartBlocksOf(events, expires - 1).has('m1')).toBe(true)
    expect(gameHostStartBlocksOf(events, expires).has('m1')).toBe(false)
  })

  it('sets a block from a queued start that stalled after the launch returned', () => {
    const queued = start(
      '2026-12-16T20:45:00.000Z',
      'failed',
      'Queued start of m1 · Pip failed: Agent startup blocked: claude-folder-trust-prompt.',
      'm1',
      ''
    )

    expect(gameHostStartBlocksOf([{ ...queued, ticket: null }], NOW).get('m1')?.ticket).toBeNull()
  })

  it("never lets a member's own failed post steer placement", () => {
    const posted = { ...start('2026-12-16T20:41:42.000Z', 'failed', BLOCKED), by: 'ORCA-1785' }

    expect(gameHostStartBlocksOf([posted], NOW).size).toBe(0)
  })
})

describe('gameHostStartBlockRefusalOf (ORCA-1798)', () => {
  const blocks = gameHostStartBlocksOf([start('2026-12-16T20:41:42.000Z', 'failed', BLOCKED)], NOW)

  it('names the host, the stalled ticket, its reason and the way past', () => {
    expect(gameHostStartBlockRefusalOf(blocks, 'm1', 'ORCA-1773-REVIEW')).toBe(
      'm1\'s last member start (ORCA-1785) stopped at agent startup at 2026-12-16T20:41:42.000Z: Agent startup blocked: claude-folder-trust-prompt. Claude Code is asking whether to trust this folder. Run claude once in that folder on this host, accept the trust prompt, then launch again. The block lasts until 2026-12-16T21:11:42.000Z or a start on m1 reaches ready. Fix that on m1, then start ORCA-1773-REVIEW there with --past-start-block "<why>", or on another host.'
    )
  })

  it('ends a reason without a sentence stop with one', () => {
    const bare = gameHostStartBlocksOf(
      [
        start(
          '2026-12-16T20:39:24.000Z',
          'failed',
          'start failed: Agent startup blocked: codex-trust-workspace'
        )
      ],
      NOW
    )

    expect(gameHostStartBlockRefusalOf(bare, 'm1', 'ORCA-1773')).toContain(
      'Agent startup blocked: codex-trust-workspace. The block lasts'
    )
  })

  it('says which host placement skipped, why, and until when', () => {
    expect(gameHostStartBlockSkipOf(blocks.get('m1')!)).toBe(
      "m1's last member start (ORCA-1785) stopped at agent startup at 2026-12-16T20:41:42.000Z (Agent startup blocked: claude-folder-trust-prompt. Claude Code is asking whether to trust this folder. Run claude once in that folder on this host, accept the trust prompt, then launch again.), skipped until 2026-12-16T21:11:42.000Z or a start on m1 reaches ready"
    )
  })

  it('refuses nothing on this Orca or on a host that is not blocked', () => {
    expect(gameHostStartBlockRefusalOf(blocks, null, 'ORCA-1')).toBeNull()
    expect(gameHostStartBlockRefusalOf(blocks, 'imac', 'ORCA-1')).toBeNull()
  })
})

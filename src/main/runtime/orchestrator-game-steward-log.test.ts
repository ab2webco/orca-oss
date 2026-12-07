import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseGameMemberSteward } from '../../shared/orchestrator-game-member-steward'
import type { GameStewardOutcome } from '../../shared/orchestrator-game-steward-outcome'
import { GameStewardLog } from './orchestrator-game-steward-log'
import { GameStoreNames } from './orchestrator-game-store-names'

const decision = (at: number, moment = 'edit') => ({
  at,
  moment,
  phase: 'implement',
  from: { model: 'claude-sonnet-5-5', effort: 'medium' },
  to: { model: 'claude-opus-5-5', effort: 'high' },
  applied: true,
  source: 'plan',
  why: 'editing code'
})

const entry = (ticket: string, session: string, decisions: ReturnType<typeof decision>[]) => ({
  ticket,
  session,
  decisions
})

describe('GameStewardLog', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'steward-log-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('appends each decision once although the pane re-sends it on every poll', async () => {
    const log = new GameStewardLog(() => dir)
    expect(await log.append('repo:a', entry('ORCA-12', 's1', [decision(1)]))).toBe(1)
    expect(await log.append('repo:a', entry('ORCA-12', 's1', [decision(1), decision(2)]))).toBe(1)
    expect((await log.read('repo:a', 'ORCA-12')).map((one) => one.at)).toEqual([1, 2])
  })

  // Why (ORCA-1350): the lead tunes the steward's per-phase turn table from this log.
  it("keeps the plugin's phase turn count from the pane's report through the file", async () => {
    const left = {
      ...decision(5, 'pr-ci'),
      phaseTurns: { phase: 'implement', turns: 37 }
    }
    const steward = parseGameMemberSteward({
      version: 1,
      session: 's1',
      ticket: 'ORCA-12',
      decisions: [left]
    })
    const log = new GameStewardLog(() => dir)
    await log.append('repo:a', {
      ticket: 'ORCA-12',
      session: 's1',
      decisions: steward?.decisions ?? []
    })
    expect((await log.read('repo:a', 'ORCA-12'))[0]?.phaseTurns).toEqual({
      phase: 'implement',
      turns: 37
    })
  })

  it('a decision with the same time from another session is its own line', async () => {
    const log = new GameStewardLog(() => dir)
    await log.append('repo:a', entry('ORCA-12', 's1', [decision(1)]))
    await log.append('repo:a', entry('ORCA-12', 's2', [decision(1)]))
    expect((await log.read('repo:a', 'ORCA-12')).map((one) => one.session)).toEqual(['s1', 's2'])
  })

  it('never rewrites the file: a restart reads what is kept and appends after it', async () => {
    await new GameStewardLog(() => dir).append('repo:a', entry('ORCA-12', 's1', [decision(1)]))
    const [file] = readdirSync(dir)
    const before = readFileSync(join(dir, file!), 'utf8')
    const again = new GameStewardLog(() => dir)
    expect(await again.append('repo:a', entry('ORCA-12', 's1', [decision(1), decision(3)]))).toBe(1)
    expect(readFileSync(join(dir, file!), 'utf8').startsWith(before)).toBe(true)
  })

  it('one file per project and ticket; an unreadable line is skipped on read', async () => {
    const log = new GameStewardLog(() => dir)
    await log.append('repo:a', entry('ORCA-12', 's1', [decision(1)]))
    await log.append('repo:a', entry('ORCA-13', 's1', [decision(1)]))
    await log.append('repo:b', entry('ORCA-12', 's1', [decision(1)]))
    const files = readdirSync(dir)
    expect(files).toHaveLength(3)
    const file = join(dir, files.find((one) => one.includes('ORCA-13'))!)
    writeFileSync(file, `${readFileSync(file, 'utf8')}{broken\n`)
    expect(await log.read('repo:a', 'ORCA-13')).toHaveLength(1)
    expect(await log.read('repo:a', 'ORCA-99')).toEqual([])
  })

  it('writes nothing for a ticket that could leave the log folder', async () => {
    const log = new GameStewardLog(() => dir)
    expect(await log.append('repo:a', entry('../x', 's1', [decision(1)]))).toBe(0)
    expect(
      await log.append('repo:a', {
        ticket: null,
        session: 's1',
        decisions: [decision(1)]
      })
    ).toBe(0)
    expect(readdirSync(dir)).toEqual([])
  })

  describe('outcomes (ORCA-1605)', () => {
    const outcome = (at: number, comments: number): GameStewardOutcome => ({
      at,
      url: 'https://github.com/o/r/pull/7',
      state: 'open',
      redHeads: [],
      headSha: null,
      changesRequested: false,
      comments,
      reopens: 0
    })
    const write = (log: GameStewardLog, one: GameStewardOutcome) =>
      log.appendOutcome('repo:a', {
        ticket: 'ORCA-12',
        session: 's1',
        outcome: one
      })

    it('keeps a snapshot only when the PR changed since the last one', async () => {
      const log = new GameStewardLog(() => dir)
      expect(await write(log, outcome(1, 0))).toBe(1)
      expect(await write(log, outcome(2, 0))).toBe(0)
      expect(await write(log, outcome(3, 2))).toBe(1)
      expect((await log.outcomes('repo:a', 'ORCA-12')).map((one) => one.at)).toEqual([1, 3])
    })

    // Why: decisions and outcomes share the ticket's file, and an older build reads it too.
    it('leaves the decisions and their dedupe as they were', async () => {
      const log = new GameStewardLog(() => dir)
      await log.append('repo:a', entry('ORCA-12', 's1', [decision(1)]))
      await write(log, outcome(2, 0))
      expect(await log.append('repo:a', entry('ORCA-12', 's1', [decision(1), decision(3)]))).toBe(1)
      expect((await log.read('repo:a', 'ORCA-12')).map((one) => one.at)).toEqual([1, 3])
      expect(await log.outcomes('repo:a', 'ORCA-12')).toHaveLength(1)
    })

    // Why: the lead's state read sends every member on each read, every few seconds.
    it('reads a file once, so a poll that brings nothing new reads nothing', async () => {
      const log = new GameStewardLog(() => dir)
      await log.append('repo:a', entry('ORCA-12', 's1', [decision(1)]))
      await write(log, outcome(2, 0))
      const [file] = readdirSync(dir)
      writeFileSync(join(dir, file!), '')
      expect(await write(log, outcome(3, 0))).toBe(0)
      expect(await log.append('repo:a', entry('ORCA-12', 's1', [decision(1)]))).toBe(0)
      expect(await write(log, outcome(4, 1))).toBe(1)
      expect(await log.outcomes('repo:a', 'ORCA-12')).toHaveLength(1)
    })

    it('writes nothing for a ticket that could leave the log folder', async () => {
      const log = new GameStewardLog(() => dir)
      const one = { ticket: '../x', session: null, outcome: outcome(1, 0) }
      expect(await log.appendOutcome('repo:a', one)).toBe(0)
      expect(readdirSync(dir)).toEqual([])
    })
  })

  // Why both names: a project's older files keep the repo id's name until a read copies them.
  it("lists one project's tickets under its file name and the repo id's older one", async () => {
    const names = new GameStoreNames((repoId) => ({ connectionId: null, path: `/r/${repoId}` }))
    const log = new GameStewardLog(() => dir, names)
    await log.append('repo:a', entry('ORCA-12', 's1', [decision(1)]))
    await new GameStewardLog(() => dir).append('repo:a', entry('ORCA-7', 's1', [decision(1)]))
    await log.append('repo:b', entry('ORCA-99', 's1', [decision(1)]))
    expect(await log.tickets('repo:a')).toEqual(['ORCA-12', 'ORCA-7'])
    expect(await log.read('repo:a', 'ORCA-7')).toHaveLength(1)
    expect(await new GameStewardLog(() => join(dir, 'missing')).tickets('repo:a')).toEqual([])
  })
})

import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchGameRedCheck, gameRedCheckPrOf } from './orchestrator-game-red-check-fetch'
import { GameRedCheckRecords } from './orchestrator-game-red-check-records'

const URL = 'https://github.com/o/r/pull/7'
const HEAD = 'a'.repeat(40)
const RUN_URL = 'https://github.com/o/r/actions/runs/99'

const proofFor = (headSha: string) => ({
  version: 1,
  pr: 7,
  headSha,
  mergeBase: 'b'.repeat(40),
  enforced: true,
  verdict: { ok: true, reason: 'ok' },
  redOnBase: 1,
  flagged: false,
  files: [{ path: 'a.test.ts', head: 'pass', base: 'fail' }],
  tests: [{ path: 'a.test.ts', name: 'one', head: 'pass', base: 'fail' }],
  e2e: []
})

/** A gh that answers like GitHub; `run download` writes the artifact into its -D folder. */
function fakeGh(options: { status?: string; artifact?: object | null; runs?: object[] } = {}) {
  const calls: string[][] = []
  const gh = async (args: string[]) => {
    calls.push(args)
    if (args[0] === 'api' && args[1] === 'repos/o/r/pulls/7') {
      return `${HEAD}\n`
    }
    if (args[0] === 'api' && args[1]!.startsWith(`repos/o/r/commits/${HEAD}/check-runs`)) {
      return JSON.stringify(
        options.runs ?? [
          {
            id: 1,
            status: 'completed',
            details_url: 'https://github.com/o/r/actions/runs/5/job/1'
          },
          {
            id: 2,
            status: options.status ?? 'completed',
            details_url: `${RUN_URL}/job/3`
          }
        ]
      )
    }
    if (args[0] === 'run' && args[1] === 'download') {
      const artifact = options.artifact === undefined ? proofFor(HEAD) : options.artifact
      if (artifact === null) {
        throw new Error('no valid artifacts found to download')
      }
      const dir = args[args.indexOf('-D') + 1]!
      await writeFile(join(dir, 'fix-pr-proof.json'), JSON.stringify(artifact))
      return ''
    }
    throw new Error(`unexpected gh ${args.join(' ')}`)
  }
  return { gh, calls }
}

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('fetchGameRedCheck', () => {
  it("reads the proof of the newest 'fix PR proof' run at the PR head", async () => {
    const { gh, calls } = fakeGh()
    const fetched = await fetchGameRedCheck(URL, gh)
    expect(fetched).toMatchObject({ headSha: HEAD, runId: 99, runUrl: RUN_URL })
    expect(fetched.proof.tests).toEqual([
      { path: 'a.test.ts', name: 'one', head: 'pass', base: 'fail' }
    ])
    expect(calls[1]![1]).toBe(`repos/o/r/commits/${HEAD}/check-runs?check_name=fix%20PR%20proof`)
    expect(calls[2]!.slice(0, 7)).toEqual([
      'run',
      'download',
      '99',
      '-R',
      'o/r',
      '-n',
      'fix-pr-proof'
    ])
    // The download folder is removed once the record is read.
    await expect(stat(calls[2]!.at(-1)!)).rejects.toThrow()
  })

  // Why: a record CI wrote for an older head must never stand for the current one.
  it('refuses a record written for another head', async () => {
    const { gh } = fakeGh({ artifact: proofFor('c'.repeat(40)) })
    await expect(fetchGameRedCheck(URL, gh)).rejects.toThrow(
      'run 99 recorded cccccccccc, not the PR head aaaaaaaaaa'
    )
  })

  it('says when the job is still running, never ran, or left no artifact', async () => {
    await expect(fetchGameRedCheck(URL, fakeGh({ status: 'in_progress' }).gh)).rejects.toThrow(
      '"fix PR proof" is still in_progress on aaaaaaaaaa'
    )
    await expect(fetchGameRedCheck(URL, fakeGh({ runs: [] }).gh)).rejects.toThrow(
      'no "fix PR proof" check has run on aaaaaaaaaa yet'
    )
    await expect(fetchGameRedCheck(URL, fakeGh({ artifact: null }).gh)).rejects.toThrow(
      'run 99 on aaaaaaaaaa has no fix-pr-proof artifact'
    )
  })

  it('reads GitHub pull request URLs only', () => {
    expect(gameRedCheckPrOf('https://GHE.example.com/o/r/pull/12/files')).toEqual({
      host: 'ghe.example.com',
      repo: 'o/r',
      number: 12
    })
    expect(() => gameRedCheckPrOf('https://gitlab.com/o/r/-/merge_requests/3')).toThrow(
      'not a GitHub pull request URL'
    )
  })
})

describe('GameRedCheckRecords', () => {
  it('keeps the newest check per PR head on disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'red-check-records-'))
    dirs.push(dir)
    const record = {
      url: URL,
      headSha: HEAD,
      runId: 1,
      checkedAt: '2026-12-06T00:00:00.000Z',
      summary: { redOnBase: 0, tests: 2, flagged: true, enforced: false }
    }
    await new GameRedCheckRecords(() => dir).save(record)
    await new GameRedCheckRecords(() => dir).save({ ...record, runId: 2 })
    expect(await new GameRedCheckRecords(() => dir).read()).toEqual([{ ...record, runId: 2 }])
  })
})

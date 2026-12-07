import { deflateSync } from 'node:zlib'
import { PNG } from 'pngjs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationDb } from './db'
import { reconcileLifecycleMessage } from './lifecycle-reconciliation'
import {
  checkWorkerReportArtifacts,
  recordWorkerReportEvidence,
  worktreeRelativePath,
  type EvidenceSource
} from './worker-report-evidence-check'
import { workerReportClaimsOf } from '../../../shared/worker-report-claims'

const ROOT = '/work/orca-1601'
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12'
const OLD_HEAD = '1111111234567890abcdef1234567890abcdef12'
const COMMIT = '9876543210fedcba9876543210fedcba98765432'

function capture(colours: number): string {
  const png = new PNG({ width: 4, height: 4 })
  for (let at = 0; at < 16; at += 1) {
    png.data.set(at % colours === 0 ? [10, 20, 30, 255] : [200, 0, 0, 255], at * 4)
  }
  return PNG.sync.write(png).toString('base64')
}

/** A few hundred bytes whose header declares a 1.6 GB RGBA image. */
function bombCapture(): string {
  const chunk = (type: string, body: Buffer): Buffer => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(body.length)
    return Buffer.concat([length, Buffer.from(type, 'ascii'), body, Buffer.alloc(4)])
  }
  const ihdr = Buffer.from([0, 0, 0x4e, 0x20, 0, 0, 0x4e, 0x20, 8, 6, 0, 0, 0])
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.alloc(1 << 20))),
    chunk('IEND', Buffer.alloc(0))
  ]).toString('base64')
}

/** The member's worktree as the host's files.readPreview answers it; absent paths throw like a missing file. */
const FILES: Record<string, { content: string; isBinary: boolean; isImage?: boolean }> = {
  'docs/report.md': { content: '# Report\nAll green.', isBinary: false },
  'test-results/shot.png': { content: capture(2), isBinary: true, isImage: true },
  'test-results/blank.png': { content: capture(1), isBinary: true, isImage: true },
  'test-results/renamed.png': {
    content: Buffer.from('not an image').toString('base64'),
    isBinary: true,
    isImage: true
  },
  'test-results/bomb.png': { content: bombCapture(), isBinary: true, isImage: true },
  'notes/empty.txt': { content: '  \n', isBinary: false }
}

function source(options: { prHead?: string; worktree?: string } = {}): EvidenceSource & {
  call: ReturnType<typeof vi.fn>
} {
  const worktree = options.worktree ?? 'id:wt-member'
  const call = vi.fn(async (method: string, params: Record<string, unknown>) => {
    expect(params.worktree).toBe(worktree)
    if (method === 'worktree.show') {
      return { worktree: { path: ROOT } }
    }
    if (method === 'git.history') {
      return {
        items: [{ id: HEAD }, { id: COMMIT }],
        currentRef: {
          id: 'refs/heads/orca-1601',
          name: 'orca-1601',
          revision: HEAD,
          category: 'branches'
        }
      }
    }
    const file = FILES[String(params.relativePath)]
    if (!file) {
      throw new Error(
        `ENOENT: no such file or directory, open '${ROOT}/${String(params.relativePath)}'`
      )
    }
    return file
  })
  return {
    worktree,
    call,
    reviewOf: async (branch) =>
      branch === 'orca-1601' ? { number: 42, headSha: options.prHead ?? HEAD } : null
  }
}

describe('checkWorkerReportArtifacts', () => {
  it('verifies a clean report: PR at the branch head, commit on the branch, report and real capture', async () => {
    const checks = await checkWorkerReportArtifacts(
      [
        { kind: 'pr', ref: 'https://github.com/o/r/pull/42' },
        { kind: 'commit', ref: COMMIT.slice(0, 10) },
        { kind: 'report', ref: `${ROOT}/docs/report.md` },
        { kind: 'file', ref: 'test-results/shot.png' }
      ],
      source()
    )
    expect(checks.map((one) => [one.verified, one.detail])).toEqual([
      [true, 'PR #42 at branch head abcdef1'],
      [true, 'on orca-1601'],
      [true, 'exists'],
      [true, 'a non-blank PNG']
    ])
  })

  it('flags a missing file, a PR whose head moved and a blank capture, each on its own', async () => {
    const checks = await checkWorkerReportArtifacts(
      [
        { kind: 'pr', ref: '#42' },
        { kind: 'file', ref: `${ROOT}/docs/missing.md` },
        { kind: 'file', ref: 'test-results/blank.png' },
        { kind: 'file', ref: 'test-results/shot.png' }
      ],
      source({ prHead: OLD_HEAD })
    )
    expect(checks.map((one) => [one.verified, one.detail])).toEqual([
      [false, 'PR #42 head 1111111 is not the branch head abcdef1'],
      [false, 'missing'],
      [false, 'blank (every pixel is one colour)'],
      [true, 'a non-blank PNG']
    ])
  })

  it('reads a capture too large to decode as unknown, not as failed or passed', async () => {
    const checks = await checkWorkerReportArtifacts(
      [{ kind: 'file', ref: 'test-results/bomb.png' }],
      source()
    )
    expect(checks.map((one) => [one.verified, one.detail])).toEqual([
      [false, 'unknown: not a PNG (too large to check)']
    ])
  })

  it('flags a renamed text capture, an empty file, a path outside the worktree, a foreign PR and an unknown commit', async () => {
    const checks = await checkWorkerReportArtifacts(
      [
        { kind: 'file', ref: 'test-results/renamed.png' },
        { kind: 'file', ref: 'notes/empty.txt' },
        { kind: 'report', ref: '/private/tmp/scratchpad/report.md' },
        { kind: 'pr', ref: 'https://github.com/o/r/pull/7' },
        { kind: 'commit', ref: 'deadbee' },
        { kind: 'commit', ref: 'the fix commit' }
      ],
      source()
    )
    expect(checks.map((one) => [one.verified, one.detail])).toEqual([
      [false, 'not a PNG (no PNG header)'],
      [false, 'empty'],
      [false, 'outside the member worktree'],
      [false, 'branch orca-1601 has PR #42, not #7'],
      [false, 'not in the last 200 commits of orca-1601'],
      [false, 'not a commit sha']
    ])
  })

  it("reads a paired host's member through the host call and its worktree id only", async () => {
    const remote = source({ worktree: 'id:remote-wt-9' })
    const checks = await checkWorkerReportArtifacts(
      [
        { kind: 'file', ref: `${ROOT}/test-results/shot.png` },
        { kind: 'pr', ref: '42' }
      ],
      remote
    )
    expect(checks.every((one) => one.verified)).toBe(true)
    expect(remote.call.mock.calls.map(([method]) => method).sort()).toEqual([
      'files.readPreview',
      'git.history',
      'worktree.show'
    ])
    expect(remote.call).toHaveBeenCalledWith('files.readPreview', {
      worktree: 'id:remote-wt-9',
      relativePath: 'test-results/shot.png'
    })
  })

  it('reads as unknown, never as passed, when the host does not answer', async () => {
    const silent: EvidenceSource = {
      worktree: 'id:wt',
      call: async () => {
        throw new Error('host timed out')
      },
      reviewOf: async () => null
    }
    const checks = await checkWorkerReportArtifacts(
      [
        { kind: 'pr', ref: '#1' },
        { kind: 'file', ref: 'a.md' }
      ],
      silent
    )
    expect(checks.map((one) => [one.verified, one.detail])).toEqual([
      [false, 'unknown: member git history not read: host timed out'],
      [false, 'unknown: member worktree not read: host timed out']
    ])
  })

  it('reads as unknown when gh fails or a file read fails for another reason than a missing file', async () => {
    const base = source()
    const flaky: EvidenceSource = {
      ...base,
      call: async (method, params) => {
        if (method === 'files.readPreview') {
          throw new Error('EACCES: permission denied')
        }
        return base.call(method, params)
      },
      reviewOf: async () => {
        throw new Error('gh: API rate limit exceeded')
      }
    }
    const checks = await checkWorkerReportArtifacts(
      [
        { kind: 'pr', ref: '#42' },
        { kind: 'file', ref: 'docs/report.md' }
      ],
      flaky
    )
    expect(checks.map((one) => [one.verified, one.detail])).toEqual([
      [false, 'unknown: gh: API rate limit exceeded'],
      [false, 'unknown: EACCES: permission denied']
    ])
  })
})

describe('worktreeRelativePath', () => {
  it.each([
    ['docs/a.md', 'docs/a.md'],
    ['./docs/a.md:12:3', 'docs/a.md'],
    [`${ROOT}/docs/a.md`, 'docs/a.md'],
    [`file://${ROOT}/docs/a.md`, 'docs/a.md'],
    [`${ROOT}-other/docs/a.md`, null],
    ['../outside.md', null],
    ['/etc/passwd', null]
  ])('%s → %s', (ref, expected) => {
    expect(worktreeRelativePath(ref, ROOT)).toBe(expected)
  })

  it('compares a Windows host path without case and with either slash', () => {
    expect(worktreeRelativePath('c:\\Work\\Orca\\shot.png', 'C:\\work\\orca')).toBe('shot.png')
  })
})

describe('recordWorkerReportEvidence', () => {
  let db: OrchestrationDb
  afterEach(() => db?.close())

  function settled(artifacts: { kind: string; ref: string }[]) {
    db = new OrchestrationDb(':memory:')
    const task = db.createTask({ spec: 'work' })
    const dispatch = db.createDispatchContext(task.id, 'term_worker')
    const message = db.insertMessage({
      from: 'term_worker',
      to: 'term_coordinator',
      subject: 'Done',
      type: 'worker_done',
      payload: JSON.stringify({
        taskId: task.id,
        dispatchId: dispatch.id,
        outcome: 'succeeded',
        envelope: {
          status: 'success',
          summary: 'Shipped.',
          artifacts,
          verification: [{ claim: 'tests pass', evidence: 'npm test: 12 passed', level: 'unit' }]
        }
      })
    })
    expect(reconcileLifecycleMessage(db, message).action).toBe('completed')
    return { taskId: task.id, dispatchId: dispatch.id, messageId: message.id }
  }

  it('stores the per-artifact result beside the report, where game state reads it', async () => {
    const { taskId, dispatchId, messageId } = settled([
      { kind: 'pr', ref: '#42' },
      { kind: 'file', ref: 'docs/missing.md' }
    ])
    const evidence = await recordWorkerReportEvidence(
      { db, sourceOf: async () => source(), now: () => new Date('2026-12-07T00:00:00Z') },
      dispatchId,
      messageId
    )
    expect(evidence).toMatchObject({ messageId, verified: 1 })
    const claims = workerReportClaimsOf(db.getTask(taskId)?.result ?? null)
    expect(claims?.evidence).toEqual({
      messageId,
      checkedAt: '2026-12-07T00:00:00.000Z',
      verified: 1,
      artifacts: [
        { kind: 'pr', ref: '#42', verified: true, detail: 'PR #42 at branch head abcdef1' },
        { kind: 'file', ref: 'docs/missing.md', verified: false, detail: 'missing' }
      ]
    })
    expect(JSON.parse(db.getTask(taskId)?.result ?? '{}').envelope.summary).toBe('Shipped.')
  })

  it('records nothing for a report with no artifacts, or for a message that is not the settled one', async () => {
    const empty = settled([])
    const sourceOf = vi.fn(async () => source())
    expect(
      await recordWorkerReportEvidence({ db, sourceOf }, empty.dispatchId, empty.messageId)
    ).toBeNull()
    db.close()
    const other = settled([{ kind: 'pr', ref: '#42' }])
    expect(
      await recordWorkerReportEvidence({ db, sourceOf }, other.dispatchId, 'msg_other')
    ).toBeNull()
    expect(sourceOf).not.toHaveBeenCalled()
    expect(workerReportClaimsOf(db.getTask(other.taskId)?.result ?? null)?.evidence).toBeUndefined()
  })

  it('marks each artifact unverified when Orca cannot tell where the member works', async () => {
    const { dispatchId, messageId } = settled([{ kind: 'commit', ref: COMMIT }])
    const evidence = await recordWorkerReportEvidence(
      { db, sourceOf: async () => null },
      dispatchId,
      messageId
    )
    expect(evidence?.artifacts).toEqual([
      {
        kind: 'commit',
        ref: COMMIT,
        verified: false,
        detail: 'unknown: Orca cannot tell where the member works'
      }
    ])
  })
})

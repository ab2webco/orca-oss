import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ClaudeBackgroundWorkSweep,
  ClaudeTranscriptTaskLedgers
} from './claude-background-work-reconcile'

let dir: string
let transcript: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orca-task-ledger-'))
  transcript = join(dir, 'session.jsonl')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const started = (id: string) =>
  JSON.stringify({
    type: 'user',
    toolUseResult: { backgroundTaskId: id, backgroundOutputPath: `/tmp/tasks/${id}.output` }
  })
const stopped = (id: string) =>
  JSON.stringify({
    type: 'user',
    toolUseResult: {
      message: `Successfully stopped task: ${id} (sleep 1)`,
      task_id: id,
      task_type: 'local_bash'
    }
  })

describe('ClaudeTranscriptTaskLedgers', () => {
  it('folds a line only once it is complete, across reads', async () => {
    const ledgers = new ClaudeTranscriptTaskLedgers()
    const line = started('a')
    writeFileSync(transcript, line.slice(0, 20))
    expect((await ledgers.read(transcript))?.outputPathById.size).toBe(0)

    appendFileSync(transcript, `${line.slice(20)}\n${stopped('a')}\n`)
    const ledger = await ledgers.read(transcript)

    expect(ledger?.outputPathById.get('a')).toBe('/tmp/tasks/a.output')
    expect(ledger?.endedIds.has('a')).toBe(true)
  })

  it('reads a rewritten transcript from the start', async () => {
    const ledgers = new ClaudeTranscriptTaskLedgers()
    writeFileSync(transcript, `${started('a')}\n${stopped('a')}\n`)
    await ledgers.read(transcript)

    writeFileSync(transcript, `${started('b')}\n`)
    const ledger = await ledgers.read(transcript)

    expect([...(ledger?.outputPathById.keys() ?? [])]).toEqual(['b'])
    expect(ledger?.endedIds.size).toBe(0)
  })

  it('reads nothing for a transcript this host does not have', async () => {
    await expect(new ClaudeTranscriptTaskLedgers().read(join(dir, 'missing.jsonl'))).resolves.toBe(
      null
    )
  })
})

describe('a transcript read in 1 MB chunks', () => {
  it('keeps a multi-byte character that a chunk boundary splits', async () => {
    const id = 'bé7'
    const prefix = '{"type":"user","pad":"'
    const middle = '","toolUseResult":{"backgroundTaskId":"b'
    // Why the arithmetic: the é's first byte is the last byte of the first 1 MB chunk.
    const pad = 'x'.repeat(1024 * 1024 - 1 - Buffer.byteLength(prefix + middle))
    writeFileSync(
      transcript,
      `${prefix}${pad}${middle}é7","backgroundOutputPath":"/tmp/tasks/${id}.output"}}\n`
    )

    const ledger = await new ClaudeTranscriptTaskLedgers().read(transcript)

    expect([...(ledger?.outputPathById.keys() ?? [])]).toEqual([id])
  })
})

describe('the sweep and a pane that started its next turn', () => {
  it('keeps the transcript cursor while the pane lives, so the transcript is not read again', async () => {
    writeFileSync(transcript, `${started('a')}\n${stopped('a')}\n`)
    const pane = {
      paneKey: 'p',
      transcriptPath: transcript,
      runningTaskIds: new Set(['a']),
      observed: 1
    }
    let waiting = true
    const ended: string[] = []
    const sweep = new ClaudeBackgroundWorkSweep(
      {
        backgroundOnlyPanes: () => (waiting ? [pane] : []),
        livePaneTranscripts: () => new Set([transcript]),
        endBackgroundWork: (one) => (ended.push(one.paneKey), false)
      },
      async () => null
    )

    await sweep.sweep()
    // Same size, end notice gone: only a re-read from the start would notice.
    writeFileSync(transcript, `${started('a')}\n${stopped('a').replace('task_id', 'task_xx')}\n`)
    waiting = false
    await sweep.sweep()
    waiting = true
    await sweep.sweep()

    expect(ended).toEqual(['p', 'p'])
  })
})

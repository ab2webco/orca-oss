import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readFakeCodexReport, readFakeCodexTurns } from './codex-chat-fake-report'

function scratch() {
  const dir = mkdtempSync(path.join(tmpdir(), 'codex-fake-report-'))
  return { reportPath: path.join(dir, 'report.json'), turnsPath: path.join(dir, 'turns.jsonl') }
}

// Why: upstream's fake rewrites its report in place, so a poll can land on an empty or cut file.
describe('the fake Codex report read', () => {
  it('reads nothing yet while the fake is mid-write, then the report once it is whole', () => {
    const fake = scratch()
    expect(readFakeCodexReport(fake)).toBeNull()
    writeFileSync(fake.reportPath, '')
    expect(readFakeCodexReport(fake)).toBeNull()
    writeFileSync(fake.reportPath, '{"methods":["initialize"],"turnIn')
    expect(readFakeCodexReport(fake)).toBeNull()
    writeFileSync(fake.reportPath, '{"methods":[],"turnInputs":[[]],"approvalResponses":[]}')
    expect(readFakeCodexReport(fake)?.turnInputs).toEqual([[]])
  })

  it('leaves out a turn line the fake has not finished writing', () => {
    const fake = scratch()
    writeFileSync(fake.turnsPath, '{"model":"m","effort":"low"}\n{"model":"m","eff')
    expect(readFakeCodexTurns(fake)).toEqual([{ model: 'm', effort: 'low' }])
  })
})

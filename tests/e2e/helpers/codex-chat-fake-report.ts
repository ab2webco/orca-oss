/** Reads what the fake Codex app-server wrote for the Codex chat specs (ORCA-1728). */

import { existsSync, readFileSync } from 'node:fs'

export type FakeCodexReport = {
  methods: string[]
  turnInputs: unknown[]
  approvalResponses: unknown[]
}

// Why null on a parse failure: upstream's fake rewrites its files in place, so a poll can read
// an empty or cut file; the caller's poll reads again once the write is whole.
function parsed<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

/** The model and effort each turn/start carried, oldest first. */
export function readFakeCodexTurns(fake: {
  turnsPath: string
}): { model?: string; effort?: string }[] {
  if (!existsSync(fake.turnsPath)) {
    return []
  }
  return readFileSync(fake.turnsPath, 'utf8')
    .split('\n')
    .map((line) => (line ? parsed<{ model?: string; effort?: string }>(line) : null))
    .filter((turn) => turn !== null)
}

/** What the latest app-server saw, or null until its report is whole. */
export function readFakeCodexReport(fake: { reportPath: string }): FakeCodexReport | null {
  return existsSync(fake.reportPath)
    ? parsed<FakeCodexReport>(readFileSync(fake.reportPath, 'utf8'))
    : null
}

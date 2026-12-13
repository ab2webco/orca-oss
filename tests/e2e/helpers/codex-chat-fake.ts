/**
 * Puts upstream's scripted fake `codex app-server` on PATH as `codex` and reads what it saw, for
 * the Codex chat specs (ORCA-1728).
 */

import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { expect } from '@stablyai/playwright-test'

const SCRIPTED_CLI = path.join(
  process.cwd(),
  'src/main/codex/__fixtures__/codex-app-server-scripted-cli.mjs'
)
const EFFORTS_PROXY = path.join(
  process.cwd(),
  'tests/e2e/fixtures/codex-app-server-with-efforts.mjs'
)

export type FakeCodex = {
  binDir: string
  reportPath: string
  /** Each turn/start's model and effort, one JSON line per turn; only with `efforts`. */
  turnsPath: string
  /** The launch env that puts the fake first on PATH. */
  env: Record<string, string>
}

export type FakeCodexReport = {
  methods: string[]
  turnInputs: unknown[]
  approvalResponses: unknown[]
}

// Why a wrapper named codex on PATH: detection lists Codex in the new-tab menu and the chat's
// launch resolves the same CLI a person's PATH would give it.
export function installFakeCodex(options: { efforts?: boolean } = {}): FakeCodex {
  const binDir = mkdtempSync(path.join(tmpdir(), 'codex-chat-bin-'))
  const reportPath = path.join(binDir, 'report.json')
  const turnsPath = path.join(binDir, 'turns.jsonl')
  const wrapper = path.join(binDir, 'codex')
  const program = options.efforts ? `"${EFFORTS_PROXY}" "${SCRIPTED_CLI}"` : `"${SCRIPTED_CLI}"`
  // Why the session id: the fake writes its report only for a chat's own app-server.
  writeFileSync(
    wrapper,
    `#!/bin/sh\nORCA_AGENT_SESSION_ID=e2e ORCA_CODEX_CONTRACT_REPORT_PATH="${reportPath}" ORCA_CODEX_E2E_TURNS_PATH="${turnsPath}" exec "${process.execPath}" ${program} "$@"\n`
  )
  chmodSync(wrapper, 0o755)
  const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH'
  const env = { [pathKey]: [binDir, process.env[pathKey] ?? ''].join(path.delimiter) }
  return { binDir, reportPath, turnsPath, env }
}

/** The model and effort each turn/start carried, oldest first. */
export function readFakeCodexTurns(fake: FakeCodex): { model?: string; effort?: string }[] {
  return existsSync(fake.turnsPath)
    ? readFileSync(fake.turnsPath, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { model?: string; effort?: string })
    : []
}

/** What the latest app-server saw; each app-server starts a fresh report. */
export function readFakeCodexReport(fake: FakeCodex): FakeCodexReport | null {
  return existsSync(fake.reportPath)
    ? (JSON.parse(readFileSync(fake.reportPath, 'utf8')) as FakeCodexReport)
    : null
}

export async function openCodexChat(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'New tab' }).first().click({ force: true })
  const codex = page.getByRole('menuitem', { name: /^Codex(?:\s|$)/i }).first()
  await expect(codex).toBeVisible({ timeout: 15_000 })
  await codex.click({ force: true })
}

export async function sendInCodexChat(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox', { name: /^Ask anything/ }).click()
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
}

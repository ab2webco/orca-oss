/**
 * ORCA-1728: a Codex tab opens as upstream's chat on our host, streams Codex's reply, shows its
 * approval and stops a turn, driven by upstream's scripted fake `codex app-server`. Captures the
 * chat at the window's narrowest, default and widest sizes, light and dark.
 */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

const SCRIPTED_CLI = path.join(
  process.cwd(),
  'src/main/codex/__fixtures__/codex-app-server-scripted-cli.mjs'
)

// Why a wrapper named codex on PATH: detection lists Codex in the new-tab menu and the chat's
// launch resolves the same CLI a person's PATH would give it.
function fakeCodexBinDir(): { dir: string; reportPath: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'codex-chat-bin-'))
  mkdirSync(dir, { recursive: true })
  const reportPath = path.join(dir, 'report.json')
  const wrapper = path.join(dir, 'codex')
  // Why the session id: the fake writes its report only for a chat's own app-server.
  writeFileSync(
    wrapper,
    `#!/bin/sh\nORCA_AGENT_SESSION_ID=e2e ORCA_CODEX_CONTRACT_REPORT_PATH="${reportPath}" exec "${process.execPath}" "${SCRIPTED_CLI}" "$@"\n`
  )
  chmodSync(wrapper, 0o755)
  return { dir, reportPath }
}

type FakeReport = { methods: string[]; turnInputs: unknown[]; approvalResponses: unknown[] }

function readReport(reportPath: string): FakeReport | null {
  return existsSync(reportPath)
    ? (JSON.parse(readFileSync(reportPath, 'utf8')) as FakeReport)
    : null
}

const { dir: binDir, reportPath } = fakeCodexBinDir()
const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH'
test.use({
  launchEnv: { [pathKey]: [binDir, process.env[pathKey] ?? ''].join(path.delimiter) }
})

async function openCodexChat(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'New tab' }).first().click({ force: true })
  const codex = page.getByRole('menuitem', { name: /^Codex(?:\s|$)/i }).first()
  await expect(codex).toBeVisible({ timeout: 15_000 })
  await codex.click({ force: true })
}

type WindowSize = { name: string; width: number; height: number }

async function windowSizes(electronApp: ElectronApplication) {
  const { min, current } = await electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!
    const [minWidth, minHeight] = win.getMinimumSize()
    const [width, height] = win.getSize()
    return { min: { width: minWidth, height: minHeight }, current: { width, height } }
  })
  const sizes: WindowSize[] = [
    { name: 'min', width: Math.max(min.width, 800), height: Math.max(min.height, 700) },
    { name: 'default', width: current.width, height: current.height },
    { name: 'max', width: 2400, height: 1400 }
  ]
  return sizes
}

async function setWindowSize(electronApp: ElectronApplication, size: WindowSize): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow }, next) => {
    const win = BrowserWindow.getAllWindows()[0]!
    win.setSize(next.width, next.height)
  }, size)
}

async function captureAllSizes(
  page: Page,
  electronApp: ElectronApplication,
  testInfo: TestInfo,
  step: string
): Promise<void> {
  const sizes = await windowSizes(electronApp)
  const original = sizes.find((size) => size.name === 'default')!
  for (const theme of ['light', 'dark'] as const) {
    await writeSettings(page, { theme })
    for (const size of sizes) {
      await setWindowSize(electronApp, size)
      await page.waitForTimeout(400)
      await page.screenshot({ path: testInfo.outputPath(`${step}-${size.name}-${theme}.png`) })
    }
  }
  await setWindowSize(electronApp, original)
  await writeSettings(page, { theme: 'light' })
}

test.describe.configure({ mode: 'serial' })

test('a Codex tab opens as a chat and runs a turn on the app-server', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  test.setTimeout(240_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { agentDefaultSurface: 'chat', theme: 'light' })
  await openCodexChat(orcaPage)
  await expect(orcaPage.getByText('Start a chat with Codex')).toBeVisible({ timeout: 20_000 })
  await captureAllSizes(orcaPage, electronApp, testInfo, '01-empty')

  await orcaPage.getByRole('textbox', { name: /^Ask anything/ }).click()
  await orcaPage.keyboard.type('Where am I?')
  await orcaPage.keyboard.press('Enter')

  await expect(orcaPage.getByText('Guest codex reply.')).toBeVisible({ timeout: 30_000 })
  await expect(orcaPage.getByText('Run a command?').first()).toBeVisible({ timeout: 30_000 })
  await captureAllSizes(orcaPage, electronApp, testInfo, '02-reply-and-approval')

  await orcaPage
    .getByRole('button', { name: /^Deny$/ })
    .first()
    .click()
  await expect
    .poll(() => readReport(reportPath)?.approvalResponses)
    .toEqual([{ decision: 'decline' }])
  expect(readReport(reportPath)?.turnInputs).toEqual([[{ type: 'text', text: 'Where am I?' }]])
  await orcaPage.waitForTimeout(800)
  await orcaPage.screenshot({ path: testInfo.outputPath('03-approval-answered.png') })

  await orcaPage
    .getByRole('button', { name: /Lane model|Model/ })
    .first()
    .click()
  await orcaPage.waitForTimeout(600)
  await captureAllSizes(orcaPage, electronApp, testInfo, '04-model-picker')
  await orcaPage.keyboard.press('Escape')

  await orcaPage.getByRole('button', { name: 'Stop the agent' }).click()
  await expect.poll(() => readReport(reportPath)?.methods).toContain('turn/interrupt')
  await expect(orcaPage.getByText('Drafting a response')).toBeHidden({ timeout: 15_000 })
  await expect(orcaPage.getByRole('button', { name: 'Stop the agent' })).toBeHidden()
  await captureAllSizes(orcaPage, electronApp, testInfo, '05-stopped')
})

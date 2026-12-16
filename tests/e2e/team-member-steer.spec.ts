/**
 * ORCA-1672: the lead steers a live member from its Home in the Team panel: a message box with Send,
 * Interrupt and a model picker, which run the same code as `orca game say|interrupt|model`. A real
 * member pane takes the keys, and Claude's own hooks make it a working Claude member.
 */
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test as base, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { openLeadHome, teamView } from './helpers/agent-home'
import { setTheme, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'

const TICKET = 'ORCA-1672'
const MESSAGE = 'Rebase on main before you push'

// Why a fake `codex` on PATH: a worker launched by name runs it, and it logs every chunk it reads.
const fakeCliDir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-member-steer-'))
const keysPath = path.join(fakeCliDir, 'keys.log')
const fakeCodexSource = `
const { appendFileSync } = require('node:fs')
if (process.argv.slice(2).includes('app-server')) {
  process.stderr.write("error: unrecognized subcommand 'app-server'\\n")
  process.exit(2)
}
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true)
}
process.stdout.write('\\u001b]0;Codex Ready\\u0007OpenAI Codex\\nmodel: e2e\\ndirectory: e2e\\n')
process.stdin.on('data', (chunk) => {
  appendFileSync(${JSON.stringify(keysPath)}, JSON.stringify(chunk.toString()) + '\\n')
})
process.stdin.resume()
setInterval(() => {}, 60_000)
`
if (process.platform === 'win32') {
  writeFileSync(path.join(fakeCliDir, 'fake-codex.js'), fakeCodexSource)
  writeFileSync(
    path.join(fakeCliDir, 'codex.cmd'),
    '@echo off\r\nnode "%~dp0\\fake-codex.js" %*\r\n'
  )
} else {
  writeFileSync(path.join(fakeCliDir, 'codex'), `#!/usr/bin/env node\n${fakeCodexSource}`)
  chmodSync(path.join(fakeCliDir, 'codex'), 0o755)
}

const test = base.extend({
  launchEnv: { PATH: `${fakeCliDir}${path.delimiter}${process.env.PATH ?? ''}` }
})

test.afterAll(() => {
  rmSync(fakeCliDir, { recursive: true, force: true })
})

/** Each chunk the member's agent read, in order. */
const readChunks = (): string[] =>
  existsSync(keysPath)
    ? readFileSync(keysPath, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as string)
    : []

test("a member's Home steers it: a message as its next prompt and an interrupt as one Esc", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const pane = await waitForActivePaneHookDescriptor(orcaPage)
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  // Why a foreground process: a lead pane back at its shell is not a live lead.
  await client.call('terminal.send', {
    terminal: lead,
    text: 'node -e "setInterval(() => {}, 1e9)"',
    enter: true
  })
  await expect
    .poll(async () => {
      const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
        terminalHandle: lead,
        project: 'e2e',
        label: 'Alfred'
      })
      return registered.result.registered
    })
    .toBe(true)
  const endpoint = await readHookEndpoint(electronApp)
  await emitCodexHookStatus(endpoint, {
    paneKey: pane.paneKey,
    worktreeId,
    state: 'working',
    prompt: 'Lead the team'
  })
  // Why wait: workerStart resolves the worktree from the runtime's scan, which can lag launch.
  await expect
    .poll(
      async () =>
        (
          await client.call<{ worktrees: { id: string }[] }>('worktree.list', {})
        ).result.worktrees.some((one) => one.id === worktreeId),
      { timeout: 60_000, message: "the runtime never listed the lead's worktree" }
    )
    .toBe(true)
  const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
    objective: 'Steer a member',
    from: lead
  })
  const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
    spec: `Work on ${TICKET}`,
    taskTitle: TICKET,
    run: run.result.run.id,
    callerTerminalHandle: lead
  })
  await client.call('orchestration.workerStart', {
    task: task.result.task.id,
    from: lead,
    worktree: `id:${worktreeId}`,
    displayName: TICKET,
    agent: 'codex',
    timeoutMs: 20_000
  })
  let worker: RuntimeTerminalListResult['terminals'][number] | undefined
  await expect
    .poll(async () => {
      const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
      worker = listed.result.terminals.find((one) => one.title === 'Codex Ready')
      return worker?.handle ?? null
    })
    .toBeTruthy()
  const memberPaneKey = `${worker!.tabId}:${worker!.leafId}`
  await expect
    .poll(() => readChunks().some((chunk) => chunk.includes('\r')), {
      timeout: 60_000,
      message: 'the brief never landed'
    })
    .toBe(true)
  // Claude's own hooks: the member is a Claude session mid-turn, so Interrupt and the picker apply.
  for (const payload of [
    { hook_event_name: 'SessionStart', source: 'startup' },
    { hook_event_name: 'UserPromptSubmit', permission_mode: 'auto', prompt: `Work on ${TICKET}` }
  ]) {
    const response = await fetch(`http://127.0.0.1:${endpoint.port}/hook/claude`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Orca-Agent-Hook-Token': endpoint.token },
      body: JSON.stringify({
        paneKey: memberPaneKey,
        tabId: worker!.tabId,
        worktreeId,
        env: endpoint.env,
        version: endpoint.version,
        payload
      })
    })
    expect(response.status, `${payload.hook_event_name} was refused`).toBe(204)
  }

  const home = await openLeadHome(orcaPage)
  const row = teamView(orcaPage).locator(`[data-team-sidebar-agent="${memberPaneKey}"]`)
  await expect(row).toBeVisible({ timeout: 90_000 })
  await row.click()
  await expect(home).toHaveAttribute('data-agent-home-role', 'member')
  const steer = home.locator('[data-team-member-steer]')
  await expect(steer).toBeVisible({ timeout: 30_000 })
  await expect(steer.locator('[data-team-steer-interrupt]')).toBeEnabled({ timeout: 30_000 })
  await expect(steer.locator('[data-team-steer-model]')).toBeVisible()

  // Why read once: the window caps the panel, so its default is what the person sees first.
  const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
  for (const [label, width] of [
    ['min', 220],
    ['default', defaultWidth]
  ] as const) {
    await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
    for (const part of [
      '[data-team-steer-message]',
      '[data-team-steer-send]',
      '[data-team-steer-interrupt]',
      '[data-team-steer-model]'
    ]) {
      const fit = await steer.locator(part).evaluate((node) => {
        const box = node.getBoundingClientRect()
        const homeBox = node.closest('[data-agent-home]')!.getBoundingClientRect()
        return box.left >= homeBox.left && box.right <= homeBox.right + 0.5 && box.width > 0
      })
      expect(fit, `${label}: ${part} sits outside the member's Home`).toBe(true)
    }
    for (const theme of THEMES) {
      await setTheme(orcaPage, theme)
      await orcaPage.mouse.move(0, 0)
      await home.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`member-steer-${label}-${theme}.png`)
      })
    }
  }
  await setTheme(orcaPage, 'light')
  await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), defaultWidth)

  // Send types the message as the member's next prompt, mid-turn.
  const before = readChunks().length
  await steer.locator('[data-team-steer-message]').fill(MESSAGE)
  await steer.locator('[data-team-steer-send]').click()
  await expect(steer.locator('[data-team-steer-line]')).toHaveText('Sent.', { timeout: 30_000 })
  await expect
    .poll(() => readChunks().slice(before).join(''), { timeout: 15_000 })
    .toContain(MESSAGE)
  await expect.poll(() => readChunks().slice(before).join('')).toContain('\r')
  await expect(steer.locator('[data-team-steer-message]')).toHaveValue('')

  // Interrupt sends one lone Esc, never Ctrl-C, and the member's pane stays open.
  const sent = readChunks().length
  await steer.locator('[data-team-steer-interrupt]').click()
  await expect(steer.locator('[data-team-steer-line]')).toHaveText(
    'Interrupted; its session stays open.',
    { timeout: 30_000 }
  )
  await expect.poll(() => readChunks().slice(sent), { timeout: 15_000 }).toEqual(['\u001b'])
  const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
  expect(listed.result.terminals.some((one) => one.handle === worker!.handle)).toBe(true)
  await home.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('member-steer-after-interrupt.png')
  })
})

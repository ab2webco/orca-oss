/**
 * ORCA-1519: a member card's open PR shows its independent reviewer's gate beside the PR chip, in
 * the gate's tone, and the badge stays inside the card from the sidebar's minimum to its maximum.
 * Needs E2E: wrapping beside a truncating chip only exists with real layout.
 */

import type { ElectronApplication, Locator } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { homeMembers, openLeadHome, openMemberHome } from './helpers/agent-home'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { setTheme, setWindowWidth, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import {
  RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA,
  RIGHT_SIDEBAR_MIN_WIDTH
} from '../../src/renderer/src/components/right-sidebar/right-sidebar-width'
import { getDefaultUIState } from '../../src/shared/constants'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

const WINDOW = 1440
const SIDEBAR_WIDTHS = [
  ['min', RIGHT_SIDEBAR_MIN_WIDTH],
  ['default', getDefaultUIState().rightSidebarWidth],
  ['max', WINDOW - RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA]
] as const
// Why: the capture matrix outruns the CI test budget; ORCA_CAPTURE_EVIDENCE=1 runs it locally.
const CAPTURE_EVIDENCE = process.env.ORCA_CAPTURE_EVIDENCE === '1'
// Each pair of gates the two members' PRs carry, so every gate shows in a capture; null is an
// older host's PR with no gate field, which draws no badge.
const GATE_SETS: readonly (readonly [string | null, string | null])[] = [
  ['findings', 'clean'],
  ['running', 'none'],
  [null, null]
]
const LANGUAGES = ['en', 'es'] as const
const WORDS: Record<(typeof LANGUAGES)[number], Record<string, string>> = {
  en: { none: 'No review', running: 'Reviewing', findings: 'Findings open', clean: 'Review clean' },
  es: {
    none: 'Sin revisión',
    running: 'Revisando',
    findings: 'Hallazgos abiertos',
    clean: 'Revisión limpia'
  }
}
// Why past 20 s: a switched gate changes no fleet state, so it shows on the panel's next 20 s read.
const NEXT_READ_MS = 30_000

type Call = (
  event: unknown,
  args: { method: string }
) => Promise<{ result?: Record<string, unknown> }>

// Why: E2E has no PR provider and no reviewer, so each member's PR and its gate are added to the
// real game.state on its way to the renderer; `globalThis.__e2eGates` picks the gates.
async function addGatedPrs(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Call> })._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = await real(event, args)
      if (args.method !== 'game.state' || !Array.isArray(response.result?.agents)) {
        return response
      }
      const gates = (globalThis as { __e2eGates?: (string | null)[] }).__e2eGates ?? []
      const agents = (response.result.agents as { displayName?: string }[]).map((one) => {
        const index = ['ORCA-4101', 'ORCA-4102'].findIndex((t) => one.displayName?.includes(t))
        return index === -1
          ? one
          : {
              ...one,
              review: {
                provider: 'github',
                number: 4101 + index,
                title: 'Review gate badge',
                url: `https://github.com/o/r/pull/${4101 + index}`,
                state: 'open',
                ci: 'success',
                ...(gates[index] ? { gate: gates[index] } : {})
              }
            }
      })
      return { ...response, result: { ...response.result, agents } }
    })
  })
}

const setGates = (app: ElectronApplication, gates: readonly (string | null)[]) =>
  app.evaluate(
    (_electron, next) => {
      ;(globalThis as { __e2eGates?: (string | null)[] }).__e2eGates = next
    },
    [...gates]
  )

// The badge and the chip sit inside the card at this width, and the chip's text is not hidden.
async function fitOf(card: Locator) {
  return card.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const parts = [...node.querySelectorAll('[data-team-pr-chip], [data-team-pr-gate]')]
    return {
      parts: parts.length,
      outside: parts.filter((part) => {
        const rect = part.getBoundingClientRect()
        return rect.left < box.left - 0.5 || rect.right > box.right + 0.5
      }).length,
      clippedBadge: [...node.querySelectorAll('[data-team-pr-gate]')].filter(
        (badge) => badge.scrollWidth > badge.clientWidth + 0.5
      ).length
    }
  })
}

test('a member card badges its PR with the review gate at every sidebar width', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(CAPTURE_EVIDENCE ? 600_000 : 240_000)
  const agent = createStdinLoggingAgent()
  try {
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
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      theme: 'dark',
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' }
    })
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
    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Review gate badge',
      from: lead
    })
    // Why: workerStart resolves `id:` through the runtime, which can list the worktree after the renderer.
    await expect
      .poll(async () => {
        const listed = await client.call<{ worktrees: { id: string }[] }>('worktree.list', {})
        return listed.result.worktrees.some((one) => one.id === worktreeId)
      })
      .toBe(true)
    const members: { paneKey: string; worktreeId: string }[] = []
    for (const [ticket, displayName] of [
      ['ORCA-4101', 'Caballero · ORCA-4101 Badge the gate'],
      ['ORCA-4102', 'Escudero · ORCA-4102 Badge the gate']
    ]) {
      const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
        spec: `Work on ${ticket}`,
        taskTitle: displayName,
        run: run.result.run.id,
        callerTerminalHandle: lead
      })
      const started = await client.call<{
        effects: { kind: string; role?: string; id?: string }[]
      }>('orchestration.workerStart', {
        task: task.result.task.id,
        from: lead,
        worktree: `id:${worktreeId}`,
        displayName,
        agent: 'codex',
        timeoutMs: 20_000
      })
      const handle = started.result.effects.find(
        (effect) => effect.kind === 'terminal' && effect.role === 'agent'
      )?.id
      const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
      const terminal = listed.result.terminals.find((one) => one.handle === handle)
      expect(terminal, `the ${ticket} terminal is not listed`).toBeTruthy()
      members.push({
        paneKey: `${terminal!.tabId}:${terminal!.leafId}`,
        worktreeId: terminal!.worktreeId
      })
    }
    // Why the hooks: a member's card is drawn from the state its agent's hook reports.
    await expect
      .poll(
        async () => {
          for (const member of members) {
            await emitCodexHookStatus(endpoint, { ...member, state: 'working', prompt: 'Work' })
          }
          const state = (
            await client.call<OrchestratorGameState>('game.state', {
              worktreeId,
              terminalHandle: lead,
              paneKey: pane.paneKey
            })
          ).result
          return state.agents.filter((one) => one.isMember).length
        },
        { timeout: 90_000, message: 'game.state never listed both members' }
      )
      .toBe(2)

    await setGates(electronApp, GATE_SETS[0])
    await addGatedPrs(electronApp)
    await setWindowWidth(electronApp, orcaPage, WINDOW)
    // The Team tab's cards are the lead Home's member rows; an open card is the member Home's Work
    // section, so each card below is that section on the member's Home (ORCA-1652).
    const panel = await openLeadHome(orcaPage, { timeout: 90_000 })
    await expect(homeMembers(orcaPage)).toHaveCount(2, { timeout: 90_000 })
    const work = panel.locator('[data-agent-home-section="work"]')
    const knight = work
    const squire = work
    const tickets = ['ORCA-4101', 'ORCA-4102'] as const
    // Why one at a time: the right sidebar shows a single Home, so opening one leaves the other.
    const openCard = async (ticket: (typeof tickets)[number]): Promise<void> => {
      await openLeadHome(orcaPage)
      await openMemberHome(orcaPage, { text: ticket })
      await expect(work.locator('[data-team-pr-chip]')).toBeVisible({ timeout: 30_000 })
    }
    await openCard('ORCA-4101')
    await expect(knight.locator('[data-team-pr-gate]')).toHaveText('Findings open')
    await expect(knight.locator('[data-team-pr-gate]')).toHaveClass(/text-status-warning/)
    await openCard('ORCA-4102')
    await expect(squire.locator('[data-team-pr-gate]')).toHaveText('Review clean')
    await expect(squire.locator('[data-team-pr-gate]')).toHaveClass(/text-status-success/)

    // Why only the first set in English in CI: the rest repaints words the unit tests pin.
    const runs = CAPTURE_EVIDENCE
      ? LANGUAGES.flatMap((language) => GATE_SETS.map((gates) => [language, gates] as const))
      : [['en', GATE_SETS[0]!] as const]
    for (const [language, gates] of runs) {
      await writeSettings(orcaPage, { uiLanguage: language })
      await setGates(electronApp, gates)
      for (const [index, card] of [knight, squire].entries()) {
        const gate = gates[index] ?? null
        // Why: an older host's set has no gate on either PR, so one card shows it.
        if (gate === null && index > 0) {
          await openCard(tickets[index]!)
          await expect(card.locator('[data-team-pr-gate]')).toHaveCount(0, {
            timeout: NEXT_READ_MS
          })
          continue
        }
        await openCard(tickets[index]!)
        const badge = card.locator('[data-team-pr-gate]')
        await (gate
          ? expect(badge).toHaveText(WORDS[language][gate]!, { timeout: NEXT_READ_MS })
          : expect(badge).toHaveCount(0, { timeout: NEXT_READ_MS }))
        const label = `${language}-${gate ?? 'old-host'}`
        for (const [name, width] of SIDEBAR_WIDTHS) {
          await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
          const left = async () => (await panel.boundingBox())?.x ?? 0
          await expect.poll(async () => Math.abs(WINDOW - (await left()) - width) <= 2).toBe(true)
          expect.soft(await fitOf(card), `${label} at the ${name} width`).toEqual({
            parts: gate ? 2 : 1,
            outside: 0,
            clippedBadge: 0
          })
          if (CAPTURE_EVIDENCE) {
            await card.evaluate((node) => node.scrollIntoView({ block: 'end' }))
            for (const theme of THEMES) {
              await setTheme(orcaPage, theme)
              const x = await left()
              await orcaPage.screenshot({
                animations: 'disabled',
                clip: {
                  x,
                  y: 0,
                  width: WINDOW - x,
                  height: await orcaPage.evaluate(() => innerHeight)
                },
                path: testInfo.outputPath(`review-gate-${label}-${name}-${theme}.png`)
              })
            }
            await setTheme(orcaPage, 'dark')
          }
        }
      }
    }
  } finally {
    agent.dispose()
  }
})

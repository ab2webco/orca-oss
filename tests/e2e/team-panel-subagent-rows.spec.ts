import type { Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { agentHome, openLeadHome, openMemberHome } from './helpers/agent-home'
import { emitClaudeHookPayload, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { seedRendererGameState } from './helpers/game-state-renderer-seed'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

const MINUTE = 60_000
// Why these: the right panel's minimum and its default; 'max' asks for more than any window allows.
const PANEL_WIDTHS = { min: 220, default: 280, max: 4000 } as const

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

const rowsOf = (card: Locator) =>
  card.locator('[data-team-subagent]').evaluateAll((rows) =>
    rows.map((row) => ({
      state: row.getAttribute('data-subagent-state'),
      tone: row.querySelector('[data-status-tone]')?.getAttribute('data-status-tone') ?? null,
      type: row.querySelector('[data-team-subagent-type]')?.textContent ?? null,
      task: row.querySelector('[data-team-subagent-task]')?.textContent ?? null
    }))
  )

// ORCA-1012: each agent's subagents sit nested under its Team card, with type, task, time and state.
test('nests the lead and members subagents under their Team cards at every panel width', async ({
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
  const repoId = await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    return state.getKnownWorktreeById(state.activeWorktreeId!)!.repoId
  })
  await writeSettings(orcaPage, {
    uiLanguage: 'en',
    orchestratorGameProjects: { [repoId]: { orchestrator: { label: 'Alfred' } } }
  })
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

  // The lead's subagents come from real Claude hooks, through main's game.state.
  const endpoint = await readHookEndpoint(electronApp)
  const hook = (payload: Record<string, unknown>) =>
    emitClaudeHookPayload(endpoint, { paneKey: pane.paneKey, worktreeId, payload })
  await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'Split the review' })
  await hook({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' })
  await hook({ hook_event_name: 'SubagentStart', agent_id: 'a2', agent_type: 'code-reviewer' })
  await hook({
    hook_event_name: 'Stop',
    background_tasks: [
      {
        id: 'a1',
        type: 'subagent',
        status: 'running',
        agent_type: 'Explore',
        description: 'Map every Team panel row'
      },
      {
        id: 'a2',
        type: 'subagent',
        status: 'running',
        agent_type: 'code-reviewer',
        description: 'Review the nested rows diff'
      }
    ]
  })
  const leadSubagents = async () =>
    (
      await client.call<OrchestratorGameState>('game.state', {
        worktreeId,
        terminalHandle: lead,
        paneKey: pane.paneKey
      })
    ).result.agents.find((one) => one.isLeader)?.subagents ?? null
  await expect
    .poll(leadSubagents, { timeout: 30_000 })
    .toEqual([
      expect.objectContaining({ id: 'a1', agentType: 'Explore', state: 'working' }),
      expect.objectContaining({ id: 'a2', agentType: 'code-reviewer', state: 'working' })
    ])

  // Why seeded: a remote member's list arrives relayed in game.state, which E2E has no paired host for.
  const now = Date.now()
  await seedRendererGameState(electronApp, {
    agents: [
      {
        paneKey: 'remote:ctx_1012',
        displayName: 'ORCA-1012 Nested subagent rows',
        agentType: 'claude',
        state: 'working',
        toolName: null,
        isLeader: false,
        isMember: true,
        stateSince: now - 9 * MINUTE,
        remote: { host: 'imac', environmentId: 'env_imac', stateKnown: true },
        subagents: [
          {
            id: 'b1',
            agentType: 'general-purpose',
            description: 'Run the Team panel suite and read every failure',
            state: 'working',
            startedAt: now - 4 * MINUTE
          },
          {
            id: 'b2',
            agentType: 'Plan',
            description: 'Ask before deleting the fixture',
            state: 'waiting',
            startedAt: now - 2 * MINUTE
          },
          {
            id: 'arev-b3',
            agentType: 'reviewer',
            description: 'Turn over, awaiting mail',
            state: 'idle',
            startedAt: now - 21 * MINUTE
          }
        ]
      }
    ]
  })

  // Subagents nest under their agent on its Home: the member's in its Work section (ORCA-1652).
  // Why the member first: the lead's rows are checked last, on the lead's Home.
  await openLeadHome(orcaPage, { timeout: 90_000 })
  // Why by key: a member row never prints its raw ticket id (owner rule, the duplicate guard).
  const seeded = { paneKey: 'remote:ctx_1012' }
  await expect(
    agentHome(orcaPage).locator(`[data-agent-home-member="${seeded.paneKey}"]`)
  ).toHaveCount(1, { timeout: 90_000 })
  const panel = await openMemberHome(orcaPage, seeded)
  const member = panel
  await expect(member.locator('[data-team-subagent]')).toHaveCount(3, { timeout: 30_000 })
  expect(await rowsOf(member)).toEqual([
    {
      state: 'working',
      tone: 'info',
      type: 'general-purpose',
      task: 'Run the Team panel suite and read every failure'
    },
    {
      state: 'waiting',
      tone: 'attention',
      type: 'Plan',
      task: 'Ask before deleting the fixture'
    },
    { state: 'idle', tone: 'idle', type: 'reviewer', task: 'Turn over, awaiting mail' }
  ])
  // Why 35 s: the member Home reads its ages off the shared 30 s clock (useNow(30_000) in
  // agent-home-member.tsx), whose last tick can predate the seed by up to 30 s.
  await expect(member.locator('[data-team-subagent-meta]')).toHaveText(
    [/^Working · 4 min$/, /^Needs you · 2 min$/, /^Idle · 21 min$/],
    { timeout: 35_000 }
  )

  await orcaPage.setViewportSize({ width: 1440, height: 900 })
  for (const [name, asked] of Object.entries(PANEL_WIDTHS)) {
    await orcaPage.evaluate(
      (width) => window.__store!.getState().setRightSidebarWidth(width),
      asked
    )
    const width = await panel.evaluate((node) => Math.round(node.getBoundingClientRect().width))
    if (name === 'max') {
      // Why: the panel stops where the window keeps its 320 px for the rest.
      expect(width, 'the max panel did not clamp to the window').toBeLessThan(1440 - 320 + 1)
      expect(width).toBeGreaterThan(PANEL_WIDTHS.default * 2)
    } else {
      expect(Math.abs(width - asked), `${name} panel is ${width}px`).toBeLessThanOrEqual(2)
    }
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
      expect(overflow, `panel overflows at ${name} ${theme}`).toBeLessThanOrEqual(0)
      const spill = await panel.evaluate((node) => {
        const right = node.getBoundingClientRect().right
        return Math.max(
          ...[...node.querySelectorAll('[data-team-subagent] *')].map(
            (one) => one.getBoundingClientRect().right - right
          )
        )
      })
      expect(spill, `a subagent row spills out at ${name} ${theme}`).toBeLessThanOrEqual(0)
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`subagent-rows-${name}-${width}-${theme}.png`)
      })
    }
  }

  const leadCard = await openLeadHome(orcaPage)
  await expect(leadCard.locator('[data-team-subagent]')).toHaveCount(2, { timeout: 30_000 })
  expect(await rowsOf(leadCard)).toEqual([
    { state: 'working', tone: 'info', type: 'Explore', task: 'Map every Team panel row' },
    {
      state: 'working',
      tone: 'info',
      type: 'code-reviewer',
      task: 'Review the nested rows diff'
    }
  ])
})

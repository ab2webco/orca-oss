/**
 * ORCA-1783, seen live in the four-team demo: a member of another project opened its workspace but
 * not its Home, and the row selected before kept the highlight; "N working" left out the open
 * project's agents. Two real projects, each with a live lead and a member in its own workspace.
 */
import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { agentHome, showTeamView, teamView } from './helpers/agent-home'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { addProjectWithoutLead } from './helpers/team-sidebar-project-without-lead'
import {
  ensureTerminalVisible,
  switchToWorktree,
  waitForActiveWorktree,
  waitForSessionReady
} from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'

type Agent = { paneKey: string; worktreeId: string }
type Project = { name: string; lead: Agent; member: Agent }

/** The open workspace's terminal as its project's live lead, working. */
async function startLeadHere(
  app: ElectronApplication,
  page: Page,
  client: RuntimeClient,
  project: string,
  label: string
): Promise<Agent & { handle: string }> {
  const worktreeId = await waitForActiveWorktree(page)
  await ensureTerminalVisible(page)
  await waitForActivePanePtyId(page)
  const pane = await waitForActivePaneHookDescriptor(page)
  const handle = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  // Why a foreground process: a lead pane back at its shell is not a live lead.
  await client.call('terminal.send', {
    terminal: handle,
    text: 'node -e "setInterval(() => {}, 1e9)"',
    enter: true
  })
  await expect
    .poll(async () => {
      const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
        terminalHandle: handle,
        project,
        label
      })
      return registered.result.registered
    })
    .toBe(true)
  await emitCodexHookStatus(await readHookEndpoint(app), {
    paneKey: pane.paneKey,
    worktreeId,
    state: 'working',
    prompt: 'Lead the team'
  })
  return { paneKey: pane.paneKey, worktreeId, handle }
}

/** A member the lead starts in a workspace of its own, in the lead's project. */
async function startMember(
  page: Page,
  client: RuntimeClient,
  lead: Agent & { handle: string },
  branch: string,
  name: string
): Promise<Agent> {
  const worktreeId = await page.evaluate(
    async ({ leadWorktreeId, branch }) => {
      const state = window.__store!.getState()
      const repoId = state.getKnownWorktreeById(leadWorktreeId)!.repoId
      return (await state.createWorktree(repoId, branch)).worktree.id
    },
    { leadWorktreeId: lead.worktreeId, branch }
  )
  await expect
    .poll(async () =>
      client.call('worktree.show', { worktree: `id:${worktreeId}` }).then(
        () => true,
        () => false
      )
    )
    .toBe(true)
  const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
    objective: `${name} works`,
    from: lead.handle
  })
  const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
    spec: `Work as ${name}`,
    taskTitle: name,
    run: run.result.run.id,
    callerTerminalHandle: lead.handle
  })
  const started = await client.call<{ effects: { kind: string; role?: string; id?: string }[] }>(
    'orchestration.workerStart',
    {
      task: task.result.task.id,
      from: lead.handle,
      worktree: `id:${worktreeId}`,
      displayName: name,
      agent: 'codex',
      timeoutMs: 20_000,
      game: true
    }
  )
  const handle = started.result.effects.find(
    (effect) => effect.kind === 'terminal' && effect.role === 'agent'
  )?.id
  const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
  const terminal = listed.result.terminals.find((one) => one.handle === handle)!
  return { paneKey: `${terminal.tabId}:${terminal.leafId}`, worktreeId: terminal.worktreeId }
}

const repoNameOf = (page: Page, worktreeId: string): Promise<string> =>
  page.evaluate((id) => {
    const state = window.__store!.getState()
    const repoId = state.getKnownWorktreeById(id)!.repoId
    return state.repos.find((one) => one.id === repoId)!.displayName
  }, worktreeId)

/** The rows drawn on the left: the open team's lead and members, every other lead and its members. */
const drawnRows = (team: Locator): Locator =>
  team.locator(
    ':is([data-team-sidebar-agent], [data-team-sidebar-lead], [data-team-sidebar-lead-member])'
  )

/** Opens every closed team in the list; another project's team starts closed. */
async function openEveryTeam(team: Locator): Promise<void> {
  const closed = team.locator(
    '[data-team-sidebar-team][data-open="false"] [data-team-sidebar-team-toggle]'
  )
  while ((await closed.count()) > 0) {
    await closed.first().click()
  }
}

/** Her row reads as the selected one, no other row does, and the right side shows her Home. */
async function expectChosen(page: Page, member: Agent, name: string): Promise<void> {
  const team = teamView(page)
  const row = team.locator(`[data-team-sidebar-agent="${member.paneKey}"]`)
  await expect(row, `${name}'s row`).toHaveAttribute('data-current', 'true', { timeout: 30_000 })
  await expect(team.locator('[data-current="true"]'), 'one selected row').toHaveCount(1)
  await expect(agentHome(page), `${name}'s Home`).toHaveAttribute(
    'data-agent-home-role',
    'member',
    { timeout: 30_000 }
  )
  // Why each part: the Home draws the name and the ticket apart.
  for (const part of name.split(' · ')) {
    await expect(agentHome(page)).toContainText(part)
  }
}

test("a member of another project opens its Home and takes the highlight, and 'working' counts every project", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(360_000)
  const agent = createStdinLoggingAgent()
  try {
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const client = new RuntimeClient(userDataDir, 30_000, null, null)
    const endpoint = await readHookEndpoint(electronApp)
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' }
    })
    await orcaPage.setViewportSize({ width: 1440, height: 900 })

    const projects: Project[] = []
    const reservasLeadWorktree = await waitForActiveWorktree(orcaPage)
    const reservasName = await repoNameOf(orcaPage, reservasLeadWorktree)
    const reservasLead = await startLeadHere(electronApp, orcaPage, client, reservasName, 'Alfred')
    projects.push({
      name: reservasName,
      lead: reservasLead,
      member: await startMember(orcaPage, client, reservasLead, 'e2e-res-1', 'Tomas · RES-1')
    })
    // The other project, opened only to start its lead in its own terminal.
    const pagosRepoId = await addProjectWithoutLead(orcaPage)
    const pagosLeadWorktree = await orcaPage.evaluate(
      (repoId) => window.__store!.getState().worktreesByRepo[repoId]![0]!.id,
      pagosRepoId
    )
    await switchToWorktree(orcaPage, pagosLeadWorktree)
    const pagosName = await repoNameOf(orcaPage, pagosLeadWorktree)
    const pagosLead = await startLeadHere(electronApp, orcaPage, client, pagosName, 'Rhea')
    projects.push({
      name: pagosName,
      lead: pagosLead,
      member: await startMember(orcaPage, client, pagosLead, 'e2e-pay-1', 'Clara · PAY-1')
    })
    const [reservas, pagos] = projects as [Project, Project]
    // Why again on each poll: the member's own start may land after the hook and reset its state.
    const allWorking = async () => {
      for (const one of projects) {
        await emitCodexHookStatus(endpoint, { ...one.member, state: 'working', prompt: 'Work' })
      }
    }

    // The first project is open, with its team, and the other lead's row under Leads.
    await switchToWorktree(orcaPage, reservas.lead.worktreeId)
    const team = await showTeamView(orcaPage)
    const header = team.locator('[data-team-sidebar-working-now]')
    for (const open of [reservas, pagos]) {
      await switchToWorktree(orcaPage, open.lead.worktreeId)
      await expect
        .poll(
          async () => {
            await allWorking()
            await openEveryTeam(team)
            return team.locator('[data-team-sidebar-lead-member]').count()
          },
          { timeout: 90_000, message: `the other team's member row with ${open.name} open` }
        )
        .toBe(1)
      // Every agent works, so the line counts each row drawn below, the open project's too.
      await expect(drawnRows(team), `rows with ${open.name} open`).toHaveCount(4, {
        timeout: 30_000
      })
      await expect(header, `the line with ${open.name} open`).toHaveAttribute(
        'data-team-sidebar-working-now',
        '4'
      )
    }
    await switchToWorktree(orcaPage, reservas.lead.worktreeId)

    // A member of the open project, then one of the other, then the first again, now the other's.
    const clicks: [Project, string][] = [
      [reservas, 'Tomas · RES-1'],
      [pagos, 'Clara · PAY-1'],
      [reservas, 'Tomas · RES-1']
    ]
    for (const [at, [project, name]] of clicks.entries()) {
      await team
        .locator(`[data-team-sidebar-lead-member="${project.member.paneKey}"]`)
        .or(team.locator(`[data-team-sidebar-agent="${project.member.paneKey}"]`))
        .click()
      await expectChosen(orcaPage, project.member, name)
      // Why away: the list reorders under the pointer, and its hover fill reads like a selection.
      await orcaPage.mouse.move(1200, 600)
      await orcaPage.screenshot({ path: testInfo.outputPath(`member-${at + 1}.png`) })
    }
  } finally {
    agent.dispose()
  }
})

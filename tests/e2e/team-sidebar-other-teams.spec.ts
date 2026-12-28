/**
 * ORCA-1783, second pass from the owner's demo window, in Spanish:
 * - a project whose lead is found before its team is read shows that lead as its team row, with its
 *   members, never the Project lead card;
 * - another project's member reads as the open team's does: name, ticket, what it does;
 * - a lead row whose host counts no one agrees with the members it shows;
 * - the members of a lead whose host is offline show no live state.
 */
import type { ElectronApplication, Locator, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'
import { waitForSessionReady } from './helpers/store'
import { startLead } from './helpers/team-sidebar-lead'
import { setTheme } from './helpers/settings-window'
import {
  installTeamSidebarSeed,
  seededMember,
  setTeamSidebarSeed,
  type TeamSidebarSeed
} from './helpers/team-sidebar-seed'

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const PAGOS_LEAD = `seedlead7:${uuid(7)}`
const PAGOS = 'api-pagos-demo'

type Member = { n: number; name: string; state: string; toolName?: string; toolInput?: string }

const PAGOS_MEMBERS: Member[] = [
  { n: 201, name: 'Clara · PAY-1', state: 'working', toolName: 'Bash', toolInput: 'pnpm test' },
  { n: 202, name: 'Moss · PAY-2', state: 'working', toolName: 'apply_patch' }
]

/** A lead the host lists, with no member count, as the host behind api-pagos-demo answered. */
function leadSeed(project: string, worktreeId: string, extra: Partial<TeamSidebarSeed> = {}) {
  return {
    agents: [],
    project: null,
    leads: [
      {
        handle: 'term_seed_7',
        project,
        label: 'Rhea',
        since: new Date(Date.now() - 30 * 60_000).toISOString(),
        paneKey: PAGOS_LEAD,
        worktreeId
      }
    ],
    ...extra
  } satisfies TeamSidebarSeed
}

/**
 * The lead's own pane and its members, as this window's agent status sees them; the members in their
 * own seeded worktrees unless `memberWorktreeId` puts them in one a project holds.
 */
async function seedPanes(
  page: Page,
  worktreeId: string,
  members: readonly Member[],
  memberWorktreeId?: string
) {
  await page.evaluate(
    ({ lead, worktreeId, members }) => {
      const store = window.__store!.getState()
      const now = Date.now()
      store.setAgentStatus(
        lead,
        { state: 'done', prompt: 'Lead the team', agentType: 'claude' },
        'Lead',
        { updatedAt: now, stateStartedAt: now - 90_000 },
        { worktreeId }
      )
      for (const member of members) {
        store.setAgentStatus(
          member.paneKey,
          {
            state: member.state,
            prompt: member.name,
            agentType: 'codex',
            ...(member.toolName ? { toolName: member.toolName } : {}),
            ...(member.toolInput ? { toolInput: member.toolInput } : {}),
            orchestration: {
              taskId: member.paneKey,
              dispatchId: member.paneKey,
              parentPaneKey: lead,
              displayName: member.name
            }
          } as never,
          member.name,
          { updatedAt: now, stateStartedAt: now - 3 * 60_000 },
          { worktreeId: member.worktreeId }
        )
      }
    },
    {
      lead: PAGOS_LEAD,
      worktreeId,
      members: members.map((one) => ({
        ...one,
        paneKey: `seedmember${one.n}:${uuid(one.n)}`,
        worktreeId: memberWorktreeId ?? `wt-seed-m${one.n}`
      }))
    }
  )
}

async function rereadLeads(page: Page): Promise<void> {
  const rail = page.locator('[data-team-sidebar-rail]')
  await rail.locator('[data-team-rail="workspaces"]').click()
  await rail.locator('[data-team-rail="team"]').click()
  await expect(page.locator('[data-team-sidebar]')).toBeVisible()
}

async function shot(page: Page, testInfo: TestInfo, name: string, width = 280): Promise<void> {
  await page.evaluate((w) => window.__store!.getState().setSidebarWidth(w), width)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.mouse.move(1200, 600)
  await page.waitForTimeout(300)
  const rail = (await page.locator('[data-team-sidebar-rail]').boundingBox())!
  const panel = (await page.locator('[data-worktree-sidebar-root]').boundingBox())!
  await page.screenshot({
    animations: 'disabled',
    clip: { x: rail.x, y: panel.y, width: panel.x + panel.width - rail.x, height: panel.height },
    path: testInfo.outputPath(`${name}-${width}.png`)
  })
}

async function openTeam(team: Locator): Promise<void> {
  if ((await team.getAttribute('data-open')) !== 'true') {
    await team.locator('[data-team-sidebar-team-toggle]').click()
  }
  await expect(team).toHaveAttribute('data-open', 'true')
}

const parts = (row: Locator) => ({
  name: row.locator('[data-team-row-part="name"]'),
  ticket: row.locator('[data-team-row-ticket]'),
  act: row.locator('[data-team-row-part="act"]')
})

async function openProject(page: Page): Promise<{ name: string; worktreeId: string }> {
  return page.evaluate(() => {
    const state = window.__store!.getState()
    const worktreeId = state.activeWorktreeId!
    const repoId = state.getKnownWorktreeById(worktreeId)!.repoId
    return { name: state.repos.find((repo) => repo.id === repoId)!.displayName, worktreeId }
  })
}

async function setUp(electronApp: ElectronApplication, orcaPage: Page): Promise<Locator> {
  await waitForSessionReady(orcaPage)
  await installTeamSidebarSeed(electronApp)
  await writeSettings(orcaPage, { uiLanguage: 'es' })
  await setTheme(orcaPage, 'light')
  const body = orcaPage.locator('[data-team-sidebar]')
  await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="team"]').click()
  await expect(body).toBeVisible()
  return body
}

test("a found lead is its project's team row from the start, with its members", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(180_000)
  const body = await setUp(electronApp, orcaPage)
  const open = await openProject(orcaPage)

  // No lead yet: the team read says so.
  await expect(body.locator('[data-team-sidebar-no-lead]')).toBeVisible({ timeout: 60_000 })

  // Then the host lists the project's lead, while the team read that would find it is still out:
  // the window the owner saw for 10 s after the lead was found.
  await setTeamSidebarSeed(electronApp, leadSeed(open.name, open.worktreeId, { delayMs: 45_000 }))
  await rereadLeads(orcaPage)
  await seedPanes(orcaPage, open.worktreeId, PAGOS_MEMBERS)

  const team = body.locator(`[data-team-sidebar-team="${open.name}"]`)
  await expect(team, 'the found lead never drew as its team row').toHaveCount(1, {
    timeout: 30_000
  })
  await expect(body.locator('[data-team-sidebar-project-lead]')).toHaveCount(0)
  await expect(body.getByText('Lead del proyecto')).toHaveCount(0)
  await expect(body.locator('[data-team-sidebar-no-lead]')).toHaveCount(0)
  await expect(team).toHaveAttribute('data-open', 'true')
  await expect(team.locator('[data-team-sidebar-lead-member]')).toHaveCount(2)
  await expect(body.locator('[data-team-sidebar-section="leads"]')).toHaveCount(1)
  await shot(orcaPage, testInfo, 'es-2-found-lead-team-row')
})

test("another project's members read as the open team's, agree with their lead, and go quiet offline", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  const body = await setUp(electronApp, orcaPage)
  await startLead(electronApp, orcaPage, { ask: false })
  const open = await openProject(orcaPage)
  const openSeed = {
    agents: [
      seededMember('2201', 'Clara · ORCA-2201', { toolName: 'Bash', toolInput: 'pnpm test' })
    ]
  }
  await setTeamSidebarSeed(electronApp, { ...leadSeed(PAGOS, 'wt-seed-7'), ...openSeed })
  await rereadLeads(orcaPage)
  await seedPanes(orcaPage, 'wt-seed-7', PAGOS_MEMBERS)

  const openTeamRow = body.locator(`[data-team-sidebar-team="${open.name}"]`)
  const pagos = body.locator(`[data-team-sidebar-team="${PAGOS}"]`)
  await expect(openTeamRow, 'the open team never drew').toHaveCount(1, { timeout: 120_000 })
  await expect(pagos).toHaveCount(1)
  await openTeam(pagos)

  // Item 3: the same row parts and words, open project or not.
  const openMember = parts(openTeamRow.locator('[data-sidebar-team-row="member"]').first())
  await expect(openMember.ticket).toHaveText('ORCA-2201')
  await expect(openMember.act).toHaveText('Ejecutando un comando')
  const clara = parts(pagos.locator('[data-team-sidebar-lead-member]').first())
  await expect(clara.name).toHaveText('Clara')
  await expect(clara.ticket).toHaveText('PAY-1')
  await expect(clara.act).toHaveText('Ejecutando un comando')
  const moss = parts(pagos.locator('[data-team-sidebar-lead-member]').nth(1))
  await expect(moss.act).toHaveText('Editando archivos')

  // Item 4: the host counts no one, yet the row says what its two working members say.
  const pagosLead = pagos.locator('[data-team-sidebar-lead]')
  await expect(pagosLead.locator('[data-team-row-part="act"]')).toHaveText('Esperando a 2 agentes')
  await expect(pagos.locator('[data-team-row-part="counts"]').first()).toHaveAttribute(
    'aria-label',
    '2 trabajando'
  )
  await shot(orcaPage, testInfo, 'es-3-4-other-team-open')
  await shot(orcaPage, testInfo, 'es-3-4-other-team-open', 220)

  // Item 5: its host goes offline; its members claim nothing live, nor in any count.
  // Why the open worktree: a project's "N working" counts only its own worktrees' rows.
  await seedPanes(orcaPage, 'wt-seed-7', PAGOS_MEMBERS, open.worktreeId)
  const workingNow = orcaPage.locator('[data-team-sidebar-working-now]')
  const busy = async (): Promise<number> =>
    (await workingNow.count()) === 0
      ? 0
      : Number(await workingNow.getAttribute('data-team-sidebar-working-now'))
  await expect.poll(busy, { message: 'the two members never counted working' }).toBeGreaterThan(1)
  const online = await busy()
  await setTeamSidebarSeed(electronApp, {
    ...leadSeed(PAGOS, 'wt-seed-7', { leadsFail: true }),
    ...openSeed
  })
  await rereadLeads(orcaPage)
  await expect(pagos.locator('[data-team-row-part="act"]').first()).toHaveText('Sin conexión')
  const offlineActs = pagos.locator('[data-team-sidebar-lead-member] [data-team-row-part="act"]')
  await expect(offlineActs).toHaveCount(2)
  for (const act of await offlineActs.all()) {
    await expect(act).not.toHaveText(/Trabajando|Te espera|Ejecutando|Editando/)
  }
  await expect(pagos.locator('[data-team-sidebar-lead-member] [data-asks]')).toHaveCount(0)
  await expect
    .poll(busy, { message: "an offline host's members still counted working" })
    .toBe(online - PAGOS_MEMBERS.length)
  await shot(orcaPage, testInfo, 'es-5-offline-host-members')
})

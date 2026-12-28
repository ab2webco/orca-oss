/**
 * ORCA-1783: every lead in the Team list is the same kind of row (face, project, state, last
 * activity, who works or needs the person), each team opens and closes on its own, several at once,
 * the choice survives a reload, and the open project shows once. Captured with 0, 1, 4 and 9 teams,
 * a long name, an offline host and at 220 px, in Spanish and English.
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

const LONG = 'plataforma-de-facturacion-electronica-para-clientes-corporativos'
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const leadPane = (n: number): string => `seedlead${n}:${uuid(n)}`

const OPEN_TEAM = [
  seededMember('2201', 'Biscuit · ORCA-2201'),
  // Why waiting: one member needs the person, as the owner asked to see.
  seededMember('2202', 'Nibbles · ORCA-2202', { state: 'waiting' }),
  seededMember('2203', 'Pebble · ORCA-2203')
]

type Other = { n: number; project: string; label: string; working: number; waiting: number }

const OTHERS: Other[] = [
  { n: 1, project: 'cineco', label: 'Castle', working: 2, waiting: 1 },
  { n: 2, project: 'tambora-web', label: 'Juniper', working: 1, waiting: 0 },
  { n: 3, project: LONG, label: 'Bartholomew', working: 0, waiting: 0 }
]

const NINE: Other[] = [
  ...OTHERS,
  ...['koombea-ci', 'jarvis-mobile', 'orca-sonar', 'lumen-api', 'ledger'].map((project, at) => ({
    n: 10 + at,
    project,
    label: `Lead${at}`,
    working: at % 2,
    waiting: at === 1 ? 1 : 0
  }))
]

function seedOf(others: readonly Other[], extra: Partial<TeamSidebarSeed> = {}): TeamSidebarSeed {
  const since = new Date(Date.now() - 50 * 60_000).toISOString()
  return {
    agents: OPEN_TEAM,
    project: null,
    leads: others.map((one) => ({
      handle: `term_seed_${one.n}`,
      project: one.project,
      label: one.label,
      since,
      paneKey: leadPane(one.n),
      worktreeId: `wt-seed-${one.n}`
    })),
    leadTeams: others.map((one) => ({
      handle: `term_seed_${one.n}`,
      paneKey: leadPane(one.n),
      members: one.working + one.waiting,
      working: one.working,
      waiting: one.waiting,
      stateSince: Date.now() - 2 * 60_000
    })),
    ...extra
  }
}

/** Each other lead's own pane, and cineco's members, as this window's agent status sees them. */
async function seedPanes(page: Page, others: readonly Other[]): Promise<void> {
  await page.evaluate(
    ({ panes, members }) => {
      const store = window.__store!.getState()
      const now = Date.now()
      for (const pane of panes) {
        store.setAgentStatus(
          pane.paneKey,
          { state: 'done', prompt: 'Lead the team', agentType: 'claude' },
          'Lead',
          { updatedAt: now, stateStartedAt: now - 90_000 },
          { worktreeId: pane.worktreeId }
        )
      }
      for (const member of members) {
        store.setAgentStatus(
          member.paneKey,
          {
            state: member.state,
            prompt: member.name,
            agentType: 'claude',
            orchestration: {
              taskId: member.paneKey,
              dispatchId: member.paneKey,
              parentPaneKey: member.parent,
              displayName: member.name
            }
          } as never,
          member.name,
          { updatedAt: now, stateStartedAt: now - 4 * 60_000 },
          { worktreeId: member.worktreeId }
        )
      }
    },
    {
      panes: others.map((one) => ({ paneKey: leadPane(one.n), worktreeId: `wt-seed-${one.n}` })),
      members: [
        { name: 'Toad · ORCA-901', state: 'working', n: 101 },
        { name: 'Moss · ORCA-902', state: 'working', n: 102 },
        { name: 'Fern · ORCA-903', state: 'waiting', n: 103 }
      ].map((one) => ({
        ...one,
        paneKey: `seedmember${one.n}:${uuid(one.n)}`,
        parent: leadPane(1),
        worktreeId: `wt-seed-m${one.n}`
      }))
    }
  )
}

/** The leads read again now: the Team view reads every host's leads when it mounts. */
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

function teams(body: Locator): Locator {
  return body.locator('[data-team-sidebar-team]')
}

async function openTeam(body: Locator, project: string): Promise<void> {
  const team = body.locator(`[data-team-sidebar-team="${project}"]`)
  if ((await team.getAttribute('data-open')) !== 'true') {
    await team.locator('[data-team-sidebar-team-toggle]').click()
  }
  await expect(team).toHaveAttribute('data-open', 'true')
}

async function openProjectName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const state = window.__store!.getState()
    const repoId = state.getKnownWorktreeById(state.activeWorktreeId!)!.repoId
    return state.repos.find((repo) => repo.id === repoId)!.displayName
  })
}

async function seedFour(app: ElectronApplication, page: Page): Promise<void> {
  await setTeamSidebarSeed(app, seedOf(OTHERS))
  await rereadLeads(page)
  await seedPanes(page, OTHERS)
}

test('every lead is a team row that opens on its own, kept across a reload, in Spanish and English', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(420_000)
  await waitForSessionReady(orcaPage)
  await installTeamSidebarSeed(electronApp)
  await writeSettings(orcaPage, { uiLanguage: 'es' })
  await setTheme(orcaPage, 'light')
  const body = orcaPage.locator('[data-team-sidebar]')
  await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="team"]').click()
  await expect(body).toBeVisible()

  // 0 teams: no lead runs anywhere.
  await expect(teams(body)).toHaveCount(0)
  await shot(orcaPage, testInfo, 'es-0-teams')

  // 1 team: the open project's, open, its project named once.
  await startLead(electronApp, orcaPage, { ask: false })
  await setTeamSidebarSeed(electronApp, seedOf([]))
  const open = await openProjectName(orcaPage)
  await expect(teams(body), 'the open team never drew').toHaveCount(1, { timeout: 120_000 })
  const openTeamRow = body.locator(`[data-team-sidebar-team="${open}"]`)
  await expect(openTeamRow).toHaveAttribute('data-open', 'true')
  await expect(body.locator('[data-team-sidebar-open-project]')).toHaveText('')
  await expect(openTeamRow.locator('[data-sidebar-team-row="member"]')).toHaveCount(3)
  await expect(openTeamRow.locator('[data-team-row-part="counts"]')).toHaveAttribute(
    'aria-label',
    '2 trabajando · 1 te necesita'
  )
  await shot(orcaPage, testInfo, 'es-1-team')

  // 4 teams, two open: each the same row, the open project once, several open at once.
  await seedFour(electronApp, orcaPage)
  await expect(teams(body)).toHaveCount(4)
  await expect(body.locator(`[data-team-sidebar-team="${open}"]`)).toHaveCount(1)
  const cineco = body.locator('[data-team-sidebar-team="cineco"]')
  await expect(cineco).toHaveAttribute('data-open', 'false')
  // Why 2 of 3: the lead waits on its working members; Fern needs the person, Needs you says so.
  await expect(cineco.locator('[data-team-row-part="act"]')).toHaveText('Esperando a 2 agentes')
  await expect(cineco.locator('[data-team-row-part="age"]')).toHaveText('1 min')
  await expect(cineco.locator('[data-team-row-part="name"]')).toHaveText('Castle')
  const selectedBefore = await orcaPage.evaluate(() => window.__store!.getState().activeWorktreeId)
  await openTeam(body, 'cineco')
  // Why: the chevron opens the team; only the row itself opens the lead.
  expect(await orcaPage.evaluate(() => window.__store!.getState().activeWorktreeId)).toBe(
    selectedBefore
  )
  await expect(cineco.locator('[data-team-sidebar-lead-member]')).toHaveCount(3)
  await expect(openTeamRow).toHaveAttribute('data-open', 'true')
  await expect(body.locator('[data-team-sidebar-team][data-open="true"]')).toHaveCount(2)
  await shot(orcaPage, testInfo, 'es-4-teams-two-open')
  await shot(orcaPage, testInfo, 'es-4-teams-two-open', 220)
  await setTheme(orcaPage, 'dark')
  await shot(orcaPage, testInfo, 'es-4-teams-two-open-dark')
  await setTheme(orcaPage, 'light')

  // The choice survives a reload; closing the open project's team is kept too.
  await openTeamRow.locator('[data-team-sidebar-team-toggle]').click()
  await expect(openTeamRow).toHaveAttribute('data-open', 'false')
  await expect(openTeamRow.locator('[data-sidebar-team-row="member"]')).toHaveCount(0)
  await orcaPage.reload({ waitUntil: 'domcontentloaded' })
  await waitForSessionReady(orcaPage)
  await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="team"]').click()
  await expect(teams(body)).toHaveCount(4, { timeout: 60_000 })
  await expect(body.locator('[data-team-sidebar-team="cineco"]')).toHaveAttribute(
    'data-open',
    'true'
  )
  await expect(body.locator(`[data-team-sidebar-team="${open}"]`)).toHaveAttribute(
    'data-open',
    'false'
  )
  await openTeam(body, open)
  await seedPanes(orcaPage, OTHERS)

  // 9 teams, with the long name, at both widths.
  await setTeamSidebarSeed(electronApp, seedOf(NINE))
  await rereadLeads(orcaPage)
  await seedPanes(orcaPage, NINE)
  await expect(teams(body)).toHaveCount(9)
  await shot(orcaPage, testInfo, 'es-9-teams')
  await shot(orcaPage, testInfo, 'es-9-teams', 220)

  // An offline host: its rows say so and claim no state or age.
  await setTeamSidebarSeed(electronApp, seedOf(OTHERS, { leadsFail: true }))
  await rereadLeads(orcaPage)
  await expect(
    body.locator('[data-team-sidebar-team="tambora-web"] [data-team-row-part="act"]')
  ).toHaveText('Sin conexión')
  await expect(
    body.locator('[data-team-sidebar-team="tambora-web"] [data-team-row-part="counts"]')
  ).toHaveCount(0)
  await shot(orcaPage, testInfo, 'es-offline-host', 220)

  // A queued member's reason reads in Spanish and whole at the default width.
  await setTeamSidebarSeed(
    electronApp,
    seedOf(OTHERS, {
      state: {
        queuedMembers: [
          {
            ticket: 'ORCA-2204',
            name: 'Clover',
            position: 1,
            waitingOn: 'memory pressure: 3.1 GB free, a setup needs 4.0 GB'
          }
        ]
      }
    })
  )
  await rereadLeads(orcaPage)
  await orcaPage.evaluate(() => window.__store!.getState().setSidebarWidth(280))
  const queuedLine = body.locator('[data-sidebar-team-row="member"] [data-team-row-part="act"]', {
    hasText: 'En cola'
  })
  await expect(queuedLine).toHaveText('En cola #1 · espera memoria libre')
  expect(
    await queuedLine.evaluate((el) => el.scrollWidth <= el.clientWidth),
    'the queued line is cut off at the default width'
  ).toBe(true)
  await shot(orcaPage, testInfo, 'es-queued-member')

  // English: the same four teams.
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await setTeamSidebarSeed(electronApp, seedOf(OTHERS))
  await rereadLeads(orcaPage)
  await seedPanes(orcaPage, OTHERS)
  await expect(
    body.locator('[data-team-sidebar-team="cineco"] [data-team-row-part="act"]').first()
  ).toHaveText('Waiting on 2 agents')
  await shot(orcaPage, testInfo, 'en-4-teams-two-open')
  await shot(orcaPage, testInfo, 'en-4-teams-two-open', 220)
})

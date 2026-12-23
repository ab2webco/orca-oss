import { test, expect } from './helpers/orca-app'
import { agentHome, expandHomeScene, openLeadHome } from './helpers/agent-home'
import { setTheme, setWindowWidth, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { openOfficeTeam, seedOfficeTeam, type SeededMember } from './helpers/team-office-seed'
import type { GameMemberSteward } from '../../src/shared/orchestrator-game-member-steward'

const sonnet = { model: 'claude-sonnet-5-5', effort: 'medium' }
const T0 = Date.UTC(2026, 10, 17, 12)
const steward: GameMemberSteward = {
  session: 's-peach',
  ticket: 'ORCA-403',
  ...sonnet,
  phase: 'implement',
  plan: 'plan',
  standDown: null,
  pinned: { model: false, effort: false },
  stepsSeen: 1,
  decisions: [
    {
      at: T0,
      moment: 'plan',
      phase: 'implement',
      from: { model: 'claude-haiku-5-5', effort: 'low' },
      to: sonnet,
      applied: true,
      source: 'plan',
      why: 'plan'
    }
  ]
}
const team: SeededMember[] = [
  { name: 'Mario · ORCA-401 Code', state: 'idle' },
  { name: 'Peach · ORCA-403 Code', state: 'working', steward },
  { name: 'Yoshi · ORCA-404 Code', state: 'idle' }
]

test.use({ orcaAppExtraEnv: { ORCA_E2E_SHOW_INACTIVE: '1' } })

// ORCA-1692: the steward stood by the lift and read as stuck; in the 3D Office it now sits at its
// own desk in an office on the balcony over the lead's, the same room with or without Jev beside it.
test("the 3D Office seats the steward in its own office, with and without Jev's room", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(600_000)
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, { members: team })
  try {
    const panel = agentHome(orcaPage)
    await writeSettings(orcaPage, {
      orchestratorGame: {
        scene: 'quest',
        panel: { look: 'game', style: 'office', diorama: true, quality: 'high' }
      }
    })
    await setWindowWidth(electronApp, orcaPage, 1440)
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.setRightSidebarOpen(true)
      state.setRightSidebarTab('agent')
      state.setRightSidebarWidth(4000)
    })
    await openLeadHome(orcaPage)
    const settled = panel.locator('[data-team-scene-webgl="off"], canvas[data-office3d-floors]')
    await expect(settled.first()).toBeAttached({ timeout: 60_000 })
    const webgl = await panel
      .locator('[data-team-scene-webgl]')
      .getAttribute('data-team-scene-webgl')
    test.skip(webgl !== 'on', `WebGL is ${webgl} on this host: the 3D Office draws its 2D fallback`)
    await expandHomeScene(orcaPage)
    const stage = panel.locator('[data-team-scene-office3d]')
    const canvas = panel.locator('canvas[data-office3d-floors]')
    for (const [label, jev] of [
      ['alone', undefined],
      ['shared', 'Two members wait on review.']
    ] as const) {
      await seedOfficeTeam(electronApp, { members: team, jev })
      await expect(canvas).toHaveAttribute('data-office3d-steward-office', label, {
        timeout: 30_000
      })
      // At rest it sits at its desk, never on a visit.
      await expect(stage.locator('[data-scene-steward]').first()).toHaveAttribute(
        'data-scene-steward',
        'post',
        { timeout: 20_000 }
      )
      for (const theme of THEMES) {
        await setTheme(orcaPage, theme)
        await orcaPage.waitForTimeout(800)
        await stage.screenshot({
          path: testInfo.outputPath(`steward-office-${label}-${theme}.png`)
        })
      }
    }
  } finally {
    dispose()
  }
})

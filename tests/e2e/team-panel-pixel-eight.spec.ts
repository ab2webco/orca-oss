import { test, expect } from './helpers/orca-app'
import { setTheme, setWindowWidth, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { openOfficeTeam, type SeededMember } from './helpers/team-office-seed'
import { agentHome } from './helpers/agent-home'

// ORCA-1393: a lead and seven members, the 2026-11-14 QA case where Pixel's ground row crowded.
const team: SeededMember[] = [
  { name: 'Ada · ORCA-401 Build', state: 'working' },
  { name: 'Bo · ORCA-402 Build', state: 'idle' },
  { name: 'Cy · ORCA-403 Build', state: 'done' },
  { name: 'Di · ORCA-404 Build', state: 'working' },
  { name: 'Ed · ORCA-405 Build', state: 'idle' },
  { name: 'Fi · ORCA-406 Build', state: 'done' },
  { name: 'Gu · ORCA-407 Build', state: 'idle' }
]

// Why opt-in: it only captures; team-scene-pixel-crowd.test.ts asserts the spacing.
test.skip(process.env.ORCA_CAPTURE_EVIDENCE !== '1', 'set ORCA_CAPTURE_EVIDENCE=1 to capture')
test.use({ orcaAppExtraEnv: { ORCA_E2E_SHOW_INACTIVE: '1' } })

test('Pixel draws a lead and seven members at the widest and narrowest panel', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, { members: team })
  try {
    const panel = agentHome(orcaPage)
    await writeSettings(orcaPage, {
      orchestratorGame: { scene: 'quest', panel: { look: 'game', style: 'pixel' } }
    })
    const scene = panel.locator('[data-team-scene="pixel"]')
    await expect(scene).toBeVisible({ timeout: 30_000 })
    await setWindowWidth(electronApp, orcaPage, 1440)
    // Why a wait: the members walk in when they join; by then every one stands at its seat.
    await orcaPage.waitForTimeout(8000)
    for (const sidebar of [350, 220]) {
      await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), sidebar)
      for (const theme of THEMES) {
        await setTheme(orcaPage, theme)
        await orcaPage.waitForTimeout(1500)
        const canvas = scene.locator('canvas').first()
        const width = await canvas.evaluate((n) => n.clientWidth)
        testInfo.annotations.push({ type: 'canvas width', description: `${sidebar}: ${width}` })
        await canvas.screenshot({ path: testInfo.outputPath(`pixel-eight-${width}-${theme}.png`) })
      }
    }
  } finally {
    dispose()
  }
})

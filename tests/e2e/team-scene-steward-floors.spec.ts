import { test, expect } from './helpers/orca-app'
import { agentHome, expandHomeScene, openLeadHome } from './helpers/agent-home'
import { setTheme, setWindowWidth } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { openOfficeTeam, seedOfficeTeam } from './helpers/team-office-seed'
import { base, haiku, opus, sonnet, stewardOf, T0 } from './helpers/team-scene-visits-seed'

test.use({ orcaAppExtraEnv: { ORCA_E2E_SHOW_INACTIVE: '1' } })

// ORCA-1692: the 2D Office building has one steward, at its post on the lead's floor; to raise a
// member on another floor it rides the car there, tells it, and rides back, its post empty meanwhile.
// Run with ORCA_E2E_RECORD_VIDEO=1 for the clip.
test('the 2D Office steward rides to a member on another floor and back', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(600_000)
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, {
    members: base()
  })
  try {
    const panel = agentHome(orcaPage)
    await writeSettings(orcaPage, {
      orchestratorGame: {
        scene: 'quest',
        panel: {
          look: 'game',
          style: 'office',
          diorama: false,
          quality: 'low'
        }
      }
    })
    await setWindowWidth(electronApp, orcaPage, 1440)
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.setRightSidebarOpen(true)
      state.setRightSidebarTab('agent')
      state.setRightSidebarWidth(4000)
    })
    await openLeadHome(orcaPage, { timeout: 90_000 })
    await expandHomeScene(orcaPage, { floors: true })
    await setTheme(orcaPage, 'dark')
    const building = panel.locator('[data-team-building]')
    await expect(building).toBeVisible({ timeout: 90_000 })
    // Why the canvas's wrapper: TeamSceneCanvas writes data-scene-steward there, '' when none.
    const STAGE = '[data-team-floor-view] > div:has(> canvas)'
    const stages = building.locator(STAGE)
    const home = building.locator(`[data-team-floor=""] ${STAGE}`)
    const away = building.locator(`[data-team-floor="gpu-box"] ${STAGE}`)
    const stewards = building.locator(`${STAGE}:not([data-scene-steward=""])`)
    // Why each 'none' is a value: an element that is missing, or never written, has no attribute.
    const none = async (stage: typeof home) => {
      await expect(stage).toHaveCount(1)
      await expect(stage).toHaveAttribute('data-scene-steward', '')
    }
    const shoot = (name: string) =>
      building.screenshot({ path: testInfo.outputPath(`${name}.png`) })

    // At rest: one steward, at its post on the lead's floor, none on gpu-box.
    await expect(home).toHaveAttribute('data-scene-steward', 'post', {
      timeout: 30_000
    })
    await expect(stages).toHaveCount(2)
    await none(away)
    await expect(stewards).toHaveCount(1)
    await shoot('floors-1-post')

    const raised = base().map((m) =>
      m.name.startsWith('Yoshi')
        ? {
            ...m,
            steward: stewardOf('s-yoshi', [
              [T0, haiku, sonnet],
              [Date.now(), sonnet, opus]
            ])
          }
        : m
    )
    await seedOfficeTeam(electronApp, { members: raised })
    const ride = (value: string | RegExp, timeout: number) =>
      expect(building).toHaveAttribute('data-team-steward-ride', value, {
        timeout
      })

    // In the car: off the lead's floor, not yet on gpu-box, the car carrying it. Why one read and a
    // fast poll: the car's travel lasts 1.2 s, and the three facts must hold at the same moment.
    const inCar = () =>
      building.evaluate((el, stage) => {
        const all = [...el.querySelectorAll(stage)]
        return {
          ride: el.getAttribute('data-team-steward-ride'),
          rider: el
            .querySelector('[data-team-elevator-rider]')
            ?.getAttribute('data-team-elevator-rider'),
          // Both floors present and written, so 0 drawn means none, not nothing read.
          written: all.filter((v) => v.getAttribute('data-scene-steward') !== null).length,
          drawn: all.filter((v) => (v.getAttribute('data-scene-steward') ?? '') !== '').length
        }
      }, STAGE)
    await expect
      .poll(inCar, { timeout: 90_000, intervals: [50] })
      .toEqual({ ride: 'travel', rider: 'steward', written: 2, drawn: 0 })
    await shoot('floors-2-in-car')

    // Beside the member: on gpu-box only, saying its raise; the lead's floor post is empty.
    await expect(away).toHaveAttribute('data-scene-steward', 'tell', {
      timeout: 60_000
    })
    await expect(building.locator('[data-scene-bubble="steward"]')).toBeVisible()
    await expect(stewards).toHaveCount(1)
    await none(home)
    await shoot('floors-3-beside-member')

    // Back: it rides home and stands at its post again, and gpu-box has none.
    await ride('return', 60_000)
    await ride('home', 30_000)
    await expect(home).toHaveAttribute('data-scene-steward', 'post', {
      timeout: 60_000
    })
    await none(away)
    await expect(stewards).toHaveCount(1)
    await shoot('floors-4-back-at-post')
  } finally {
    dispose()
  }
})

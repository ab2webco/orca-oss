import { test, expect } from './helpers/orca-app'
import { agentHome } from './helpers/agent-home'
import { setTheme, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { openOfficeTeam } from './helpers/team-office-seed'

// ORCA-660: Pixel's sky follows the project's zone and moves with the clock, not the hour it opened at.
// Both instants fall on 2 December in Tokyo, so the theme of the day stays put; on a UTC or Bogota
// machine each is the opposite light, so a sky that read the machine's clock would be inverted.
const TOKYO_NOON = Date.UTC(2026, 11, 2, 3, 0)
const TOKYO_NIGHT = Date.UTC(2026, 11, 2, 14, 0)

test.use({ orcaAppExtraEnv: { ORCA_E2E_SHOW_INACTIVE: '1' } })

test("Pixel's sky follows the project's zone and turns with the clock", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(420_000)
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, {
    members: [{ name: 'Ada · ORCA-401 Build', state: 'working' }]
  })
  try {
    const panel = agentHome(orcaPage)
    const scene = panel.locator('[data-team-scene="pixel"]')
    await writeSettings(orcaPage, {
      orchestratorGame: {
        scene: 'quest',
        timezone: 'Asia/Tokyo',
        panel: { look: 'game', style: 'pixel' }
      }
    })
    await expect(scene.getByRole('img', { name: 'Live team scene' })).toBeVisible({
      timeout: 30_000
    })
    // The sky's mean lightness: the top fifth of the stage, above every figure; NaN while it resizes.
    const skyLightness = (): Promise<number> =>
      scene.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
        const rows = Math.floor(canvas.height / 5)
        if (canvas.width === 0 || rows === 0) {
          return Number.NaN
        }
        const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, rows).data
        let sum = 0
        for (let i = 0; i < data.length; i += 4) {
          sum += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!
        }
        return sum / (data.length / 4)
      })
    // Why read after: the value must describe the sky the screenshots show.
    const shoot = async (hour: string): Promise<number> => {
      for (const theme of THEMES) {
        await setTheme(orcaPage, theme)
        await orcaPage.waitForTimeout(700)
        await panel.screenshot({ path: testInfo.outputPath(`pixel-tokyo-${hour}-${theme}.png`) })
      }
      return skyLightness()
    }

    // Why only Date.now: Playwright's clock also fakes requestAnimationFrame, which stops the frames.
    const fixNow = (epochMs: number): Promise<void> =>
      orcaPage.evaluate((at) => {
        Date.now = () => at
      }, epochMs)
    // Why the hour before the sky: the zone lands with the panel's next read and the clock with its
    // minute tick, so a sky read sooner is the machine's own hour, light or dark (ORCA-1563).
    const stageHour = (): Promise<string | null> => scene.getAttribute('data-team-scene-hour')
    // Why no remount: the panel's own minute tick must relight the stage it already shows.
    await fixNow(TOKYO_NOON)
    await expect.poll(stageHour, { timeout: 90_000, intervals: [2_000] }).toBe('12.00')
    await expect.poll(skyLightness, { timeout: 30_000 }).toBeGreaterThan(100)
    const noon = await shoot('noon')
    await fixNow(TOKYO_NIGHT)
    await expect.poll(stageHour, { timeout: 90_000, intervals: [2_000] }).toBe('23.00')
    await expect.poll(skyLightness, { timeout: 30_000 }).toBeLessThan(noon / 2)
    const night = await shoot('night')
    expect(noon, 'the noon sky stayed light through its screenshots').toBeGreaterThan(100)
    expect(night, 'the night sky stayed dark through its screenshots').toBeLessThan(noon / 2)
  } finally {
    dispose()
  }
})

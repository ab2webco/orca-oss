import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { agentHome } from './helpers/agent-home'
import { setTheme, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { openOfficeTeam } from './helpers/team-office-seed'
import { QUEST_SCENE } from '../../resources/claude-plugins/orca-game/hooks/scenes/quest'
import { themeOfDay } from '../../resources/claude-plugins/orca-game/hooks/scenes/scene-theme'

// ORCA-715: a project's sceneTheme repaints Pixel; unset keeps the day rotation. The clock sits on
// a day the rotation gives Quest its plain look, so the chosen Autumn must show as a change.
const DAY_MS = 86_400_000
const BASE_DAY = Math.floor(Date.UTC(2026, 11, 1) / DAY_MS)
const PLAIN_DAY = [0, 1, 2]
  .map((one) => BASE_DAY + one)
  .find((day) => !themeOfDay(QUEST_SCENE, day))!
const PLAIN_NOON = PLAIN_DAY * DAY_MS + 12 * 3_600_000
const MIN_WIDTH = 600

test.use({ orcaAppExtraEnv: { ORCA_E2E_SHOW_INACTIVE: '1' } })

async function setWindowWidth(app: ElectronApplication, page: Page, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    BrowserWindow.getAllWindows()[0]?.setSize(size, 900)
  }, width)
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
}

test("a project's chosen scene theme repaints Pixel, and unset keeps the day's plain look", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(420_000)
  const launchedWidth = await orcaPage.evaluate(() => window.innerWidth)
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, {
    members: [{ name: 'Ada · ORCA-401 Build', state: 'working' }]
  })
  try {
    const repoId = await orcaPage.evaluate(() => window.__store!.getState().repos[0]?.id ?? '')
    expect(repoId, 'the fixture seeds a repo').not.toBe('')
    const panel = agentHome(orcaPage)
    const scene = panel.locator('[data-team-scene="pixel"]')
    await writeSettings(orcaPage, {
      orchestratorGame: { scene: 'quest', timezone: 'UTC', panel: { look: 'game', style: 'pixel' } }
    })
    await expect(scene.getByRole('img', { name: 'Live team scene' })).toBeVisible({
      timeout: 30_000
    })
    // Why only Date.now: Playwright's clock also fakes requestAnimationFrame, which stops the frames.
    await orcaPage.evaluate((at) => {
      Date.now = () => at
    }, PLAIN_NOON)
    // Why the hour first: the panel reads the clock on its own tick, and the theme of the day with it.
    await expect
      .poll(() => scene.getAttribute('data-team-scene-hour'), {
        timeout: 90_000,
        intervals: [2_000]
      })
      .toBe('12.00')

    // The mean colour of the land under the figures, where Autumn mixes its ground and plants.
    const landColour = (): Promise<number[]> =>
      scene.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
        const top = Math.floor(canvas.height * 0.7)
        if (canvas.width === 0 || canvas.height - top === 0) {
          return [Number.NaN, Number.NaN, Number.NaN]
        }
        const { data } = canvas
          .getContext('2d')!
          .getImageData(0, top, canvas.width, canvas.height - top)
        const sum = [0, 0, 0]
        for (let i = 0; i < data.length; i += 4) {
          sum[0] += data[i]!
          sum[1] += data[i + 1]!
          sum[2] += data[i + 2]!
        }
        return sum.map((one) => one / (data.length / 4))
      })
    const distance = (a: number[], b: number[]): number =>
      Math.hypot(...a.map((one, index) => one - b[index]!))

    const widths = [
      { name: 'min', width: MIN_WIDTH },
      { name: 'default', width: launchedWidth }
    ]
    const shots: Record<string, number[]> = {}
    const shoot = async (choice: string): Promise<void> => {
      for (const { name, width } of widths) {
        await setWindowWidth(electronApp, orcaPage, width)
        for (const theme of THEMES) {
          await setTheme(orcaPage, theme)
          await orcaPage.waitForTimeout(700)
          await panel.screenshot({
            path: testInfo.outputPath(`scene-theme-${choice}-${name}-${theme}.png`)
          })
          shots[`${choice}-${name}-${theme}`] = await landColour()
        }
      }
    }

    await shoot('unset')
    const plain = await landColour()
    await writeSettings(orcaPage, {
      orchestratorGameProjects: { [repoId]: { sceneTheme: 'Autumn' } }
    })
    // Why poll: the panel takes the choice from game state on its next read.
    await expect
      .poll(async () => distance(await landColour(), plain), { timeout: 60_000 })
      .toBeGreaterThan(4)
    await shoot('autumn')

    for (const { name } of widths) {
      for (const theme of THEMES) {
        expect(
          distance(shots[`autumn-${name}-${theme}`]!, shots[`unset-${name}-${theme}`]!),
          `Autumn repaints the land at the ${name} width in ${theme}`
        ).toBeGreaterThan(4)
      }
    }
  } finally {
    dispose()
  }
})

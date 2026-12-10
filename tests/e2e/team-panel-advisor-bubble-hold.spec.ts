import { writeFile } from 'node:fs/promises'
import { test, expect } from './helpers/orca-app'
import { agentHome } from './helpers/agent-home'
import { setTheme, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { openOfficeTeam, readSceneNumber, seedOfficeTeam } from './helpers/team-office-seed'

// A shorter stretch of Jev's bubble between two drops is a flash, not a line anyone can read.
const FLASH_MS = 300
// Jev's bubble fades 6 s after its line; the walk home is read inside that.
const WALK_MS = 5500
const asking = (state: string) => [{ name: 'Ada · ORCA-401 Build', state }]

// Why test.use: a never-shown window paints about once a second on CI, too sparse for any walk.
test.use({ orcaAppExtraEnv: { ORCA_E2E_SHOW_INACTIVE: '1' } })

// ORCA-1173: as the lead walked home past Jev by steps, Jev's bubble flashed back for a few frames
// between two drops; it now stays off until its room lasts.
test("Jev's bubble never flashes while the lead walks home past it, at the panel's min, default and max width", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(480_000)
  await waitForSessionReady(orcaPage)
  // Why first: the team setup sets its own width, and the default is one of the three read.
  const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const leadPane = await waitForActivePaneHookDescriptor(orcaPage)
  // Why short: the flash was measured for bubbles 66 to 80 px wide; one digit keeps each round's width.
  const team = { members: asking('working'), jev: 'Watch' }
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, team)
  try {
    // Why a tool step: with none the lead has no bubble, and Jev's never yields to it.
    await emitCodexHookStatus(await readHookEndpoint(electronApp), {
      paneKey: leadPane.paneKey,
      worktreeId,
      state: 'working',
      tool: 'exec_command'
    })
    // Why low and no diorama: the 2D Figures stage, the one whose bubbles flashed; the diorama
    // setting, not quality, draws Figures in 3D.
    await writeSettings(orcaPage, {
      pluginSystemEnabled: true,
      orchestratorGame: {
        panel: { look: 'game', style: 'figures', quality: 'low', diorama: false }
      }
    })
    const scene = agentHome(orcaPage).locator('[data-team-scene="figures"]')
    const stage = scene.getByRole('img', { name: 'Live team scene' }).first()
    await expect(stage).toBeVisible({ timeout: 30_000 })
    await expect(scene.locator('[data-scene-bubble="lead"]')).toHaveText('Exec command', {
      timeout: 30_000
    })
    const jevX = () => readSceneNumber(scene, 'data-scene-advisor-x')
    await expect.poll(jevX, { timeout: 30_000, message: 'no Jev on the stage' }).not.toBeNaN()
    const track: Record<string, unknown> = {}
    let said = 0
    // Each a new line, so Jev says it; one digit, so each is as wide as the one measured before it.
    const nextLine = (): string => `${team.jev} · ${(++said % 9) + 1}`
    const setPanel = async (width: number): Promise<number> => {
      await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
      await orcaPage.waitForTimeout(800)
      return stage.evaluate((canvas) => canvas.clientWidth)
    }
    const jevBubbleWidth = (): Promise<number> =>
      scene
        .locator('[data-scene-bubble="advisor"]')
        .evaluate((one: HTMLElement) =>
          one.style.visibility === 'visible' ? one.offsetWidth : Number.NaN
        )
        .catch(() => Number.NaN)
    // The lead goes out to Ada, who asks, then walks home past Jev as Jev says a new line.
    const walkHome = async (label: string, stageWidth: number): Promise<void> => {
      await seedOfficeTeam(electronApp, { members: asking('waiting'), jev: team.jev })
      await expect
        .poll(() => scene.locator('[data-scene-lead-attends="true"]').count(), {
          timeout: 30_000,
          message: `the lead never went out to Ada at ${label}`
        })
        .toBe(1)
      await orcaPage.waitForTimeout(3000)
      // Every change of Jev's bubble, timed in the page, from Jev's new line while the lead walks home.
      await scene.evaluate((root) => {
        const shown = (): boolean =>
          root.querySelector<HTMLElement>('[data-scene-bubble="advisor"]')?.style.visibility ===
          'visible'
        const log: { at: number; shown: boolean }[] = [{ at: performance.now(), shown: shown() }]
        const observer = new MutationObserver(() => {
          const now = shown()
          if (now !== log.at(-1)!.shown) {
            log.push({ at: performance.now(), shown: now })
          }
        })
        observer.observe(root, { attributes: true, childList: true, subtree: true })
        Object.assign(window, { __jevBubble: { log, observer } })
      })
      await seedOfficeTeam(electronApp, {
        members: asking('working'),
        jev: nextLine()
      })
      await orcaPage.waitForTimeout(WALK_MS)
      const log = await orcaPage.evaluate(() => {
        const { log, observer } = (
          window as unknown as {
            __jevBubble: { log: { at: number; shown: boolean }[]; observer: MutationObserver }
          }
        ).__jevBubble
        observer.disconnect()
        return log.map((one) => ({ at: Math.round(one.at - log[0]!.at), shown: one.shown }))
      })
      const flashes = log.flatMap((one, i) => {
        const next = log[i + 1]
        return one.shown && i > 0 && next && next.at - one.at < FLASH_MS
          ? [`${one.at}-${next.at} ms`]
          : []
      })
      track[`${label} ${stageWidth}px`] = log
      expect
        .soft(flashes, `Jev's bubble flashed at the ${label} panel, stage ${stageWidth} px`)
        .toEqual([])
      expect
        .soft(
          await scene.locator('[data-scene-lead-attends="true"]').count(),
          `the lead stayed by Ada at ${label}`
        )
        .toBe(0)
    }

    for (const [label, width] of [
      ['min', 220],
      ['default', defaultWidth],
      ['max', 4000]
    ] as const) {
      const stageWidth = await setPanel(width)
      // Captured while Jev's new line is up: its bubble fades 6 s after it.
      await seedOfficeTeam(electronApp, {
        members: asking('working'),
        jev: nextLine()
      })
      await expect
        .poll(jevBubbleWidth, { timeout: 5000, message: `Jev's bubble never showed at ${label}` })
        .not.toBeNaN()
      for (const theme of THEMES) {
        await setTheme(orcaPage, theme)
        await orcaPage.waitForTimeout(400)
        await agentHome(orcaPage).screenshot({
          path: testInfo.outputPath(`team-panel-advisor-hold-${label}-${theme}.png`)
        })
      }
      await walkHome(label, stageWidth)
    }

    // Where it flashed: with one member, a stage 259 to 264 px wider than Jev's bubble (director
    // probe, bubbles 66 to 80 px wide, ORCA-1173), so each walk sets the stage from the bubble as this host measures it.
    for (const extra of [259, 261, 263]) {
      let stageWidth = await setPanel(defaultWidth)
      await seedOfficeTeam(electronApp, {
        members: asking('working'),
        jev: nextLine()
      })
      await expect
        .poll(jevBubbleWidth, { timeout: 10_000, message: "Jev's bubble never showed" })
        .not.toBeNaN()
      const target = (await jevBubbleWidth()) + extra
      stageWidth = await setPanel(defaultWidth + target - stageWidth)
      expect(
        Math.abs(stageWidth - target),
        `stage ${stageWidth} px, wanted ${target}`
      ).toBeLessThanOrEqual(1)
      await walkHome(`bubble + ${extra}`, stageWidth)
    }
    await writeFile(testInfo.outputPath('jev-bubble-track.json'), JSON.stringify(track, null, 1))
  } finally {
    dispose()
  }
})

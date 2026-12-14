import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import { writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { test, expect } from './helpers/orca-app'
import { agentHome, showTeamView } from './helpers/agent-home'
import { setTheme, setWindowWidth, THEMES, WIDTHS } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { openOfficeTeam, seedOfficeTeam, type SeededMember } from './helpers/team-office-seed'

// ORCA-1296: Figures as the 3D diorama, one island per machine, each member at its own plot.
const team: SeededMember[] = [
  { name: 'Ada · ORCA-401 Build', state: 'waiting' },
  { name: 'Bo · ORCA-402 Build', state: 'working' },
  { name: 'Cy · ORCA-403 Build', state: 'working', review: 'open' },
  { name: 'Di · ORCA-404 Build', state: 'done' },
  { name: 'Fi · ORCA-406 Build', state: 'working', host: 'm2' },
  { name: 'Gu · ORCA-407 Build', state: 'idle', host: 'gpu-box' }
]

test.use({ orcaAppExtraEnv: { ORCA_E2E_SHOW_INACTIVE: '1' } })

/** The alpha of a computed CSS color: `rgba(…, a)`, `color(… / a)`, `oklab(… / a)`, or 1. */
function backgroundAlpha(color: string): number {
  const slash = color.match(/\/\s*([\d.]+)(%?)\s*\)$/)
  if (slash) {
    return Number(slash[1]) / (slash[2] ? 100 : 1)
  }
  const rgba = color.match(/^rgba\((?:[^,]+,){3}\s*([\d.]+)\)$/)
  return rgba ? Number(rgba[1]) : 1
}

/** Whether the diorama got WebGL: 'on' once it drew its islands, 'off' once it fell back to 2D. */
async function dioramaWebgl(panel: Locator): Promise<'on' | 'off'> {
  const state = async () => {
    const scene = panel.locator('[data-team-scene-webgl]')
    if ((await scene.getAttribute('data-team-scene-webgl')) === 'off') {
      return 'off'
    }
    const islands = await panel
      .locator('[data-team-scene-diorama] canvas')
      .getAttribute('data-diorama-islands')
      .catch(() => null)
    return islands ? 'on' : 'pending'
  }
  await expect.poll(state, { timeout: 30_000 }).not.toBe('pending')
  return (await state()) as 'on' | 'off'
}

test('Figures draws the team as the diorama, an island per machine, at every width', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  const jev = 'Jev · approves Ada’s Edit'
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, { members: team, jev })
  try {
    const panel = agentHome(orcaPage)
    // Why the plugin system: the panel shows Jev only while it is on.
    await writeSettings(orcaPage, {
      pluginSystemEnabled: true,
      orchestratorGame: { scene: 'quest', panel: { look: 'game', style: 'figures', diorama: true } }
    })
    const canvas = panel.locator('[data-team-scene-diorama] canvas')
    const webgl = await dioramaWebgl(panel)
    testInfo.annotations.push({ type: 'webgl', description: webgl })
    if (webgl === 'off') {
      // Linux E2E runs with the GPU off, as a user with hardware acceleration off: Figures in 2D.
      await expect(panel.getByRole('img', { name: 'Live team scene' })).toBeVisible()
      await expect(canvas).toHaveCount(0)
    } else {
      // Home plus the two paired machines the members run on.
      await expect(canvas).toHaveAttribute('data-diorama-islands', '3')
      await expect(canvas).toHaveAttribute('data-diorama-advisor', 'tower', { timeout: 30_000 })
      // The lead walks its round: the stage is not the same picture three seconds later.
      const before = await canvas.screenshot({ path: testInfo.outputPath('diorama-motion-a.png') })
      await orcaPage.waitForTimeout(3000)
      const after = await canvas.screenshot({ path: testInfo.outputPath('diorama-motion-b.png') })
      expect(Buffer.compare(before, after), 'the diorama stood still').not.toBe(0)
      // The camera follows the lead; Show all frames the world, a drag frees it, Follow returns.
      await expect(canvas).toHaveAttribute('data-diorama-camera', 'lead')
      await panel.getByRole('button', { name: 'Show all' }).click()
      await expect(canvas).toHaveAttribute('data-diorama-camera', 'all')
      await orcaPage.waitForTimeout(2500)
      await canvas.screenshot({ path: testInfo.outputPath('diorama-camera-all.png') })
      const box = (await canvas.boundingBox())!
      await orcaPage.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await orcaPage.mouse.down()
      await orcaPage.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2 + 30, {
        steps: 6
      })
      await orcaPage.mouse.up()
      await expect(canvas).toHaveAttribute('data-diorama-camera', 'free')
      await panel.getByRole('button', { name: 'Follow the lead' }).click()
      await expect(canvas).toHaveAttribute('data-diorama-camera', 'lead')
      await orcaPage.waitForTimeout(2500)
      await canvas.screenshot({ path: testInfo.outputPath('diorama-camera-lead.png') })
      // Direct pace brings the court mage; Low resources draws flat figures without shadows.
      for (const [name, look] of [
        ['mage', { pace: 'direct' }],
        ['low', { quality: 'low', pace: 'normal' }]
      ] as const) {
        await writeSettings(orcaPage, {
          pluginSystemEnabled: true,
          orchestratorGame: {
            scene: 'quest',
            panel: { look: 'game', style: 'figures', diorama: true, ...look }
          }
        })
        await panel.getByRole('button', { name: 'Show all' }).click()
        await orcaPage.waitForTimeout(2500)
        await expect(canvas).toHaveAttribute('data-diorama-islands', /\d/)
        await canvas.screenshot({ path: testInfo.outputPath(`diorama-${name}.png`) })
      }
      await writeSettings(orcaPage, {
        pluginSystemEnabled: true,
        orchestratorGame: {
          scene: 'quest',
          panel: { look: 'game', style: 'figures', diorama: true }
        }
      })
      await panel.getByRole('button', { name: 'Follow the lead' }).click()
      // Jev decides in Ada's pane, a member joins here and a machine connects with one more.
      await seedOfficeTeam(electronApp, {
        jev,
        members: [
          { ...team[0]!, decisions: [{ id: 'd1', verdict: 'allow', gesture: 'approved' }] },
          ...team.slice(1),
          { name: 'Ho · ORCA-408 Build', state: 'working' },
          { name: 'Io · ORCA-409 Build', state: 'working', host: 'm3' }
        ]
      })
      await expect(canvas).toHaveAttribute('data-diorama-cues', /bird:office:0/, {
        timeout: 30_000
      })
      await expect(canvas).toHaveAttribute('data-diorama-cues', /arrive:office:6/)
      await expect(canvas).toHaveAttribute('data-diorama-cues', /rise:m3/)
      await expect(canvas).toHaveAttribute('data-diorama-islands', '4')
      for (const [n, wait] of [
        [1, 400],
        [2, 1200],
        [3, 1500]
      ] as const) {
        await orcaPage.waitForTimeout(wait)
        await canvas.screenshot({ path: testInfo.outputPath(`diorama-moment-${n}.png`) })
      }
    }
    for (const width of WIDTHS) {
      await setWindowWidth(electronApp, orcaPage, width)
      await orcaPage.evaluate((wide) => {
        const s = window.__store!.getState()
        s.setRightSidebarOpen(true)
        s.setRightSidebarTab('agent')
        if (wide) {
          s.setRightSidebarWidth(350)
        }
      }, width === 1440)
      for (const theme of THEMES) {
        await setTheme(orcaPage, theme)
        await orcaPage.waitForTimeout(700)
        const overflow = await panel.evaluate((n) => n.scrollWidth - n.clientWidth)
        expect(overflow, `panel overflows at ${width} ${theme}`).toBeLessThanOrEqual(0)
        await panel.screenshot({ path: testInfo.outputPath(`diorama-${width}-${theme}.png`) })
        if (webgl === 'on') {
          // ORCA-1365: in dark the camera buttons were ~5% white, so the scene showed through.
          for (const name of ['Follow the lead', 'Show all']) {
            const alpha = await panel
              .getByRole('button', { name })
              .evaluate((b) => getComputedStyle(b).backgroundColor)
              .then(backgroundAlpha)
            expect(alpha, `${name} fill at ${width} ${theme}`).toBeGreaterThanOrEqual(0.95)
          }
        }
      }
    }
  } finally {
    dispose()
  }
})

/** Sweeps the canvas until a pointer position lights `key`, so a figure is hovered by what it shows. */
async function hoverFigureOnCanvas(page: Page, canvas: Locator, key: string): Promise<void> {
  const box = (await canvas.boundingBox())!
  for (let fy = 0.15; fy <= 0.9; fy += 0.05) {
    for (let fx = 0.05; fx <= 0.95; fx += 0.05) {
      await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy)
      if ((await canvas.getAttribute('data-diorama-lit')) === key) {
        return
      }
    }
  }
  throw new Error(`no point on the diorama lights ${key}`)
}

// ORCA-1336: a Team row and its figure light each other, the lead and advisor too; leaving clears them.
test('hovering a Team row or a figure lights the other in Figures, and leaving clears it, at both looks', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(900_000)
  const jev = 'Jev · approves Ada’s Edit'
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, { members: team, jev })
  try {
    const panel = agentHome(orcaPage)
    const canvas = panel.locator('[data-team-scene-diorama] canvas')
    const flat = panel.getByRole('img', { name: 'Live team scene' })
    // Why by key: a member row never prints its raw ticket id (owner rule); Bo is the second seed.
    const bo = panel.locator('[data-agent-home-member="office:1"]')
    const lead = panel.locator('[data-agent-home-header]')
    for (const look of [
      { name: 'illustrated', quality: 'high' },
      { name: 'low', quality: 'low' }
    ] as const) {
      for (const theme of THEMES) {
        await writeSettings(orcaPage, {
          pluginSystemEnabled: true,
          orchestratorGame: {
            scene: 'quest',
            panel: { look: 'game', style: 'figures', diorama: true, quality: look.quality }
          }
        })
        await setTheme(orcaPage, theme)
        const boKey = (await bo.getAttribute('data-agent-home-member'))!
        const tag = `${look.name}-${theme}`
        const webgl = await dioramaWebgl(panel)
        testInfo.annotations.push({ type: 'webgl', description: webgl })

        if (webgl === 'on') {
          await expect(canvas).toHaveAttribute('data-diorama-islands', /\d/)
          // Row to figure: the Bo row and the lead row each light their figure. The advisor's
          // header mark, its row on the Home, left the Home in 3da83296bfd (ORCA-1652).
          for (const [row, key] of [
            [bo, boKey],
            [lead, 'lead']
          ] as const) {
            await row.hover()
            await expect(canvas).toHaveAttribute('data-diorama-lit', key)
            await expect(row).toHaveAttribute('data-team-card-lit', '')
            if (row === bo) {
              // The whole panel, so the hovered row and its ringed figure share one image.
              await orcaPage.waitForTimeout(500)
              await panel.screenshot({
                path: testInfo.outputPath(`hover-row-to-figure-${tag}.png`)
              })
            }
            await orcaPage.mouse.move(1, 1)
            await expect(canvas).toHaveAttribute('data-diorama-lit', '')
            await expect(row).not.toHaveAttribute('data-team-card-lit')
          }
          // Figure to row: a pointer over Bo's figure lights Bo's row, and the ring is captured.
          await hoverFigureOnCanvas(orcaPage, canvas, boKey)
          await expect(bo).toHaveAttribute('data-team-card-lit', '')
          await orcaPage.waitForTimeout(500)
          await panel.screenshot({ path: testInfo.outputPath(`hover-figure-to-row-${tag}.png`) })
          await orcaPage.mouse.move(1, 1)
          await expect(canvas).toHaveAttribute('data-diorama-lit', '')
          await expect(bo).not.toHaveAttribute('data-team-card-lit')
          await orcaPage.waitForTimeout(500)
          await panel.screenshot({ path: testInfo.outputPath(`hover-clear-${tag}.png`) })
        } else {
          // WebGL is off on Linux E2E, so Figures is the 2D scene: its lit label names the row.
          await expect(canvas).toHaveCount(0)
          await bo.hover()
          await expect(panel.locator(`[data-scene-who="${boKey}"]`)).toHaveCount(1)
          await expect(bo).toHaveAttribute('data-team-card-lit', '')
          await orcaPage.waitForTimeout(500)
          await flat.screenshot({ path: testInfo.outputPath(`hover-2d-lit-${tag}.png`) })
          await orcaPage.mouse.move(1, 1)
          await expect(panel.locator('[data-scene-who]')).toHaveCount(0)
          await expect(bo).not.toHaveAttribute('data-team-card-lit')
          await orcaPage.waitForTimeout(500)
          await flat.screenshot({ path: testInfo.outputPath(`hover-2d-clear-${tag}.png`) })
          // The lead row lights its own row in the 2D scene too.
          for (const row of [lead]) {
            await row.hover()
            await expect(row).toHaveAttribute('data-team-card-lit', '')
            await orcaPage.mouse.move(1, 1)
            await expect(row).not.toHaveAttribute('data-team-card-lit')
          }
        }
      }
    }
  } finally {
    dispose()
  }
})

/** How many pixels differ between two PNG captures of the same size. */
function changedPixels(a: Buffer, b: Buffer): number {
  const [pa, pb] = [PNG.sync.read(a), PNG.sync.read(b)]
  let changed = 0
  for (let i = 0; i < pa.data.length; i += 4) {
    const d =
      Math.abs(pa.data[i]! - pb.data[i]!) +
      Math.abs(pa.data[i + 1]! - pb.data[i + 1]!) +
      Math.abs(pa.data[i + 2]! - pb.data[i + 2]!)
    changed += d > 24 ? 1 : 0
  }
  return changed
}

/**
 * A PNG of what the window shows under `el`. Why not Playwright's screenshot: on macOS it moves
 * the pointer to wherever the real cursor rests over the window, which ends a row's hover.
 */
async function captureOf(app: ElectronApplication, el: Locator): Promise<Buffer> {
  const box = (await el.boundingBox())!
  const png = await app.evaluate(async ({ BrowserWindow }, r) => {
    const rect = {
      x: Math.round(r.x),
      y: Math.round(r.y),
      width: Math.round(r.width),
      height: Math.round(r.height)
    }
    const image = await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(rect)
    return image.toPNG().toString('base64')
  }, box)
  return Buffer.from(png, 'base64')
}

// ORCA-1361: a resting member sits by the fire, its origin under the island, and its ring was too.
test('hovering a resting member’s row rings its figure by the fire, visible in light and dark', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  // Why reduced motion: the stage paints one still frame, so the ring is the only change on hover.
  await orcaPage.emulateMedia({ reducedMotion: 'reduce' })
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, {
    members: [
      { name: 'Bo · ORCA-402 Build', state: 'working' },
      { name: 'Pa · ORCA-409 Build', state: 'paused' }
    ]
  })
  try {
    const panel = agentHome(orcaPage)
    const canvas = panel.locator('[data-team-scene-diorama] canvas')
    // Why the left row: a paused member is not in the Home's Team now (activeTeamMembersOf), and
    // its left Team row rings its figure too (445c0ad34d8, ORCA-1652). Pa is the second seed.
    const resting = (await showTeamView(orcaPage)).locator('[data-team-sidebar-agent="office:1"]')
    for (const theme of THEMES) {
      await writeSettings(orcaPage, {
        orchestratorGame: {
          scene: 'quest',
          panel: { look: 'game', style: 'figures', diorama: true }
        }
      })
      await setTheme(orcaPage, theme)
      const webgl = await dioramaWebgl(panel)
      testInfo.annotations.push({ type: 'webgl', description: webgl })
      test.skip(webgl !== 'on', 'WebGL is off (Linux E2E turns the GPU off): no 3D ring to see')
      const key = (await resting.getAttribute('data-team-sidebar-agent'))!
      await orcaPage.mouse.move(1, 1)
      await expect(canvas).toHaveAttribute('data-diorama-lit', '')
      await orcaPage.waitForTimeout(500)
      const unlit = await captureOf(electronApp, canvas)
      await resting.hover()
      await expect(canvas).toHaveAttribute('data-diorama-lit', key)
      await orcaPage.waitForTimeout(500)
      const lit = await captureOf(electronApp, canvas)
      writeFileSync(
        testInfo.outputPath(`hover-resting-${theme}.png`),
        await captureOf(electronApp, panel)
      )
      await expect(canvas, 'the hover held through the captures').toHaveAttribute(
        'data-diorama-lit',
        key
      )
      // Under the island the ring changed no pixel; on it, its band covers hundreds.
      expect(changedPixels(unlit, lit), `ring drawn in ${theme}`).toBeGreaterThan(150)
    }
  } finally {
    await orcaPage.emulateMedia({ reducedMotion: null })
    dispose()
  }
})

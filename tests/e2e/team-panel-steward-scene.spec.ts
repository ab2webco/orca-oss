import type { ElectronApplication, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { agentHome, expandHomeScene, openLeadHome, openMemberHome } from './helpers/agent-home'
import { setTheme, setWindowWidth, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { openOfficeTeam, seedOfficeTeam, type SeededMember } from './helpers/team-office-seed'
import type { GameMemberSteward } from '../../src/shared/orchestrator-game-member-steward'
import type { GamePanelStyle } from '../../src/shared/orchestrator-game-panel'

const WIDTHS = [1440, 768, 390, 320]
const haiku = { model: 'claude-haiku-5-5', effort: 'low' }
const sonnet = { model: 'claude-sonnet-5-5', effort: 'medium' }
const opus = { model: 'claude-opus-5-5', effort: 'high' }
const T0 = Date.UTC(2026, 10, 17, 12)

// Its first move is on the stage before the panel opens, so only the moves after it are visits.
const stewardAfter = (moves: number): GameMemberSteward => {
  const decisions = [
    { at: T0, moment: 'plan', from: haiku, to: sonnet },
    ...Array.from({ length: moves }, (_, i) =>
      i % 2 === 0
        ? { at: T0 + i + 1, moment: 'edit', from: sonnet, to: opus }
        : { at: T0 + i + 1, moment: 'pr-ci', from: opus, to: haiku }
    )
  ].map((one) => ({ ...one, phase: 'implement', applied: true, source: 'plan', why: one.moment }))
  const last = decisions.at(-1)!.to
  return {
    session: 's-peach',
    ticket: 'ORCA-403',
    ...last,
    phase: 'implement',
    plan: 'plan',
    standDown: null,
    pinned: { model: false, effort: false },
    stepsSeen: 3,
    decisions: decisions.slice(-10)
  }
}

// Peach's card after `moves` visits: the stage's own move, then up and down in turn.
const movedText = (moves: number): string =>
  moves === 0
    ? 'Haiku 5.5 → Sonnet 5.5 · medium'
    : moves % 2 === 1
      ? 'Sonnet 5.5 → Opus 5.5 · high'
      : 'Opus 5.5 → Haiku 5.5 · low'

const team = (moves: number): SeededMember[] => [
  { name: 'Mario · ORCA-401 Code', state: 'idle' },
  { name: 'Luigi · ORCA-402 Code', state: 'idle' },
  { name: 'Peach · ORCA-403 Code', state: 'working', steward: stewardAfter(moves) },
  { name: 'Yoshi · ORCA-404 Code', state: 'idle' }
]

// Why test.use: a never-shown window paints about once a second on CI, too sparse for any walk.
test.use({ orcaAppExtraEnv: { ORCA_E2E_SHOW_INACTIVE: '1' } })

/** Peach's moves on a seeded team, the visit each one starts, and the panel shown for it. */
function stewardStage(electronApp: ElectronApplication, orcaPage: Page, testInfo: TestInfo) {
  const panel = agentHome(orcaPage)
  let moves = 0
  const peachModel = panel.locator('[data-agent-home-meta] [data-team-model]')
  const visit = async (style: string, name: string): Promise<void> => {
    // Why: a member the scene first meets with the move already made only joins, unvisited, so
    // the move goes out once the scene holds Peach as the last move left her (ORCA-1466).
    // Peach's model shows on her Home now (ORCA-1652); the scene is on the lead's.
    await openMemberHome(orcaPage, { text: 'Peach' })
    await expect(peachModel).toHaveText(movedText(moves), { timeout: 30_000 })
    await openLeadHome(orcaPage)
    await expandHomeScene(orcaPage)
    await expect(
      panel
        .locator(`[data-team-scene="${style}"]`)
        .first()
        .getByRole('img', { name: 'Live team scene' })
    ).toBeVisible()
    // Why: a read still marked updating sets no baseline, so the next read would be the first.
    await expect(panel.getByText('Updating the team…')).toBeHidden({ timeout: 30_000 })
    const scene = panel.locator(`[data-team-scene="${style}"]`).first()
    // ORCA-1692: each stage says where the steward is; it waits at its post between visits.
    const at = scene.locator('[data-scene-steward]')
    await expect(at).toHaveAttribute('data-scene-steward', 'post', { timeout: 20_000 })
    await scene.screenshot({ path: testInfo.outputPath(`${name}-post.png`) })
    moves += 1
    await seedOfficeTeam(electronApp, { members: team(moves) })
    const bubble = scene.locator('[data-scene-bubble="steward"]')
    await expect(bubble, `no steward line: ${name}`).toBeVisible({ timeout: 20_000 })
    await expect(bubble).toHaveText(
      moves % 2 === 1
        ? 'Orca steward ↑ Up to Opus 5.5 · high editing code'
        : 'Orca steward ↓ Down to Haiku 5.5 · low watching the PR and CI'
    )
    const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
    expect(overflow, `panel overflows: ${name}`).toBeLessThanOrEqual(0)
    // ORCA-1509: in the 3D scenes the line clears Follow the lead and Show all, or they yield.
    const covered = () =>
      scene.evaluate((node) => {
        const line = node.querySelector('[data-scene-bubble="steward"]')!.getBoundingClientRect()
        return [...node.querySelectorAll('button')]
          .filter((b) => b.checkVisibility({ visibilityProperty: true }))
          .map((b) => ({ name: b.textContent, at: b.getBoundingClientRect() }))
          .filter(
            ({ at }) =>
              line.left < at.right &&
              at.left < line.right &&
              line.top < at.bottom &&
              at.top < line.bottom
          )
          .map(({ name, at }) => `${name} ${JSON.stringify(at)} under ${JSON.stringify(line)}`)
      })
    // Why polled: the Button's transition holds a yielding row's visibility for its 150 ms.
    await expect
      .poll(covered, {
        message: `steward line covers the scene's buttons: ${name}`,
        timeout: 2_000
      })
      .toEqual([])
    await scene.screenshot({ path: testInfo.outputPath(`${name}.png`) })
    // Why: the next visit starts from a stage the steward has left, not mid-walk.
    await expect(bubble).toBeHidden({ timeout: 15_000 })
    await expect(at).toHaveAttribute('data-scene-steward', 'post', { timeout: 20_000 })
    await scene.screenshot({ path: testInfo.outputPath(`${name}-back.png`) })
    // A yielded camera row comes back once the steward has had its say.
    await expect(scene.locator('[data-scene-controls="yield"]')).toHaveCount(0)
  }
  const show = async (
    scene: string,
    style: GamePanelStyle,
    width: number,
    quality: 'low' | 'high' = 'low',
    /** The panel's own width; without it a 1440 window opens the panel at 640. */
    panelWidth?: number
  ): Promise<void> => {
    await writeSettings(orcaPage, {
      orchestratorGame: {
        scene,
        panel: { look: 'game', style, diorama: quality === 'high', quality }
      }
    })
    await setWindowWidth(electronApp, orcaPage, width)
    await orcaPage.evaluate(
      (wanted) => {
        const state = window.__store!.getState()
        state.setRightSidebarOpen(true)
        state.setRightSidebarTab('agent')
        if (wanted !== null) {
          state.setRightSidebarWidth(wanted)
        }
      },
      panelWidth ?? (width === 1440 ? 640 : null)
    )
    // Why the canvas: Office and Figures hold a placeholder while art decodes, and the canvas
    // mounting after the next move would take that move as its opening team, with no visit.
    await expect(
      panel
        .locator(`[data-team-scene="${style}"]`)
        .first()
        .getByRole('img', { name: 'Live team scene' })
    ).toBeVisible()
  }
  return { panel, visit, show }
}

// ORCA-1242 PR 4: with Jev absent, the Orca steward walks to the member whose model it raised or
// lowered and says why, in every panel style and in each built-in scene's own colours.
test('the Orca steward visits the member whose model it moved, in every style and scene', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(900_000)
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, { members: team(0) })
  try {
    const { visit, show } = stewardStage(electronApp, orcaPage, testInfo)
    for (const style of ['office', 'figures', 'pixel'] as const) {
      for (const width of WIDTHS) {
        await show('quest', style, width)
        for (const theme of THEMES) {
          await setTheme(orcaPage, theme)
          await visit(style, `${style}-quest-${width}-${theme}`)
        }
      }
    }
    for (const scene of ['jrpg', 'tamer', 'vigilante']) {
      await show(scene, 'pixel', 1440)
      for (const theme of THEMES) {
        await setTheme(orcaPage, theme)
        await visit('pixel', `pixel-${scene}-1440-${theme}`)
      }
    }
  } finally {
    dispose()
  }
})

// ORCA-1386: the default panel draws Office and Figures in 3D, and there the steward walks to the
// member and says why as well. Where WebGL is off (Linux E2E, the iMac) both draw their 2D
// fallback, which the test above covers, so this one skips with that reason.
// Why panel widths: desktop Orca keeps a desktop window, and the panel holding the scene varies.
test('the Orca steward visits the member in the 3D Office and the Figures diorama', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(900_000)
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, { members: team(0) })
  try {
    const { panel, visit, show } = stewardStage(electronApp, orcaPage, testInfo)
    // Why read before any show: that is the panel's default; the window caps the max.
    const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
    const panelWidths = [
      ['min', 220],
      ['default', defaultWidth],
      ['max', 4000]
    ] as const
    await show('quest', 'office', 1440, 'high', defaultWidth)
    // Why a built stage or 'off': the gate reads 'on' until the first WebGL context fails.
    const settled = panel.locator('[data-team-scene-webgl="off"], canvas[data-office3d-floors]')
    await expect(settled.first()).toBeAttached({ timeout: 30_000 })
    const webgl = await panel
      .locator('[data-team-scene-webgl]')
      .getAttribute('data-team-scene-webgl')
    testInfo.annotations.push({ type: 'webgl', description: String(webgl) })
    test.skip(
      webgl !== 'on',
      `WebGL is ${webgl} on this host: the 3D scenes draw their 2D fallback`
    )
    for (const style of ['office', 'figures'] as const) {
      const drawn = style === 'office' ? '[data-team-scene-office3d]' : '[data-team-scene-diorama]'
      for (const [label, panelWidth] of panelWidths) {
        await show('quest', style, 1440, 'high', panelWidth)
        await expect(panel.locator(drawn)).toBeVisible({ timeout: 30_000 })
        for (const theme of THEMES) {
          await setTheme(orcaPage, theme)
          await visit(style, `${style}-3d-${label}-${theme}`)
        }
      }
    }
  } finally {
    dispose()
  }
})

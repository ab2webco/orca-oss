import { test, expect } from './helpers/orca-app'
import { agentHome, expandHomeScene, openLeadHome } from './helpers/agent-home'
import { setTheme, setWindowWidth, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { openOfficeTeam, seedOfficeTeam, type SeededMember } from './helpers/team-office-seed'
import type { GameMemberSteward } from '../../src/shared/orchestrator-game-member-steward'

const haiku = { model: 'claude-haiku-5-5', effort: 'low' }
const sonnet = { model: 'claude-sonnet-5-5', effort: 'medium' }
const opus = { model: 'claude-opus-5-5', effort: 'high' }
const stewardOf = (session: string, moves: [number, typeof sonnet, typeof sonnet][]) =>
  ({
    session,
    ticket: 'ORCA-403',
    ...moves.at(-1)![2],
    phase: 'implement',
    plan: 'plan',
    standDown: null,
    pinned: { model: false, effort: false },
    stepsSeen: moves.length,
    decisions: moves.map(([at, from, to]) => ({
      at,
      moment: 'edit',
      phase: 'implement',
      from,
      to,
      applied: true,
      source: 'plan',
      why: 'plan'
    }))
  }) as GameMemberSteward
const T0 = Date.UTC(2026, 10, 17, 12)
// Why so long: the owner asked that the lead's whole line read with a long member name too.
// The scene says the character, the part before " · ", so that part is the 31-character name.
const LONG_CHARACTER = 'Bartholomew-Maximiliano-Ignatio'
const LONG = `${LONG_CHARACTER} · ORCA-499 Code`
const base = (): SeededMember[] => [
  { name: 'Mario · ORCA-401 Code', state: 'working', review: 'open' },
  {
    name: 'Peach · ORCA-403 Code',
    state: 'working',
    steward: stewardOf('s-peach', [[T0, haiku, sonnet]])
  },
  {
    name: 'Yoshi · ORCA-404 Code',
    state: 'working',
    host: 'gpu-box',
    steward: stewardOf('s-yoshi', [[T0, haiku, sonnet]])
  }
]

test.use({ orcaAppExtraEnv: { ORCA_E2E_SHOW_INACTIVE: '1' } })

// ORCA-1692: a lead visit must read as a talk, with the member's name and why, long enough to read;
// the steward leaves its office, rides the lift to another floor, tells the member and comes back.
// Run with ORCA_E2E_RECORD_VIDEO=1 for the clip; the stills mark each visit's moment.
test('the 3D Office plays a new member, a red CI and the steward on another floor', async ({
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
          diorama: true,
          quality: 'high'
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
    await openLeadHome(orcaPage)
    const settled = panel.locator('[data-team-scene-webgl="off"], canvas[data-office3d-floors]')
    await expect(settled.first()).toBeAttached({ timeout: 60_000 })
    const webgl = await panel
      .locator('[data-team-scene-webgl]')
      .getAttribute('data-team-scene-webgl')
    test.skip(webgl !== 'on', `WebGL is ${webgl} on this host: the 3D Office draws its 2D fallback`)
    await expandHomeScene(orcaPage)
    await setTheme(orcaPage, 'dark')
    const stage = panel.locator('[data-team-scene-office3d]')
    const canvas = panel.locator('canvas[data-office3d-floors]')
    await expect(canvas).toHaveAttribute('data-scene-steward', 'post', {
      timeout: 30_000
    })
    const shoot = (name: string) => stage.screenshot({ path: testInfo.outputPath(`${name}.png`) })
    const bubble = stage.locator('[data-scene-bubble="lead"]')

    // 1. A new member with a long name joins: the lead brings its folder and says its name.
    const joined = [...base(), { name: LONG, state: 'working' }]
    await seedOfficeTeam(electronApp, { members: joined })
    await expect(canvas).toHaveAttribute('data-office3d-lead-says', /^joined:/, { timeout: 90_000 })
    await expect(bubble).toContainText(LONG_CHARACTER)
    const since = Date.now()
    await shoot('visit-1-joined')
    await expect(canvas).toHaveAttribute('data-office3d-lead-says', '', {
      timeout: 30_000
    })
    expect(Date.now() - since).toBeGreaterThanOrEqual(3_000)

    // 2. Mario's CI goes red: the lead walks over, says so, and Mario turns to answer.
    const red = joined.map((m) =>
      m.name.startsWith('Mario') ? { ...m, ci: 'failure' as const } : m
    )
    await seedOfficeTeam(electronApp, { members: red })
    await expect(canvas).toHaveAttribute('data-office3d-lead-says', /^ciRed:/, {
      timeout: 90_000
    })
    await expect(bubble).toContainText('Mario')
    await expect(bubble).toContainText('CI is red')
    await shoot('visit-2-ci-red')
    await expect(canvas).toHaveAttribute('data-office3d-lead-says', '', {
      timeout: 30_000
    })

    // 3. The steward raises Yoshi on the gpu-box floor: out of its office, down, the lift, and back.
    const now = Date.now()
    const raised = red.map((m) =>
      m.name.startsWith('Yoshi')
        ? {
            ...m,
            steward: stewardOf('s-yoshi', [
              [T0, haiku, sonnet],
              [now, sonnet, opus]
            ])
          }
        : m
    )
    await seedOfficeTeam(electronApp, { members: raised })
    await expect(canvas).toHaveAttribute('data-scene-steward', 'visit', {
      timeout: 60_000
    })
    await expect(stage.locator('[data-scene-bubble="steward"]')).toBeVisible({
      timeout: 90_000
    })
    await shoot('visit-3-steward-tells')
    await expect(canvas).toHaveAttribute('data-scene-steward', 'post', {
      timeout: 120_000
    })
    await shoot('visit-3-steward-back')
  } finally {
    dispose()
  }
})

// ORCA-1692: the owner asked for a real crossing at full size: the Figures steward walks to its boat,
// rows to Yoshi's island on gpu-box, tells it, and rows back to its post. Record with ORCA_E2E_RECORD_VIDEO=1.
test('the Figures steward rows to a member on another island and back', async ({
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
          style: 'figures',
          diorama: true,
          quality: 'high'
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
    await openLeadHome(orcaPage)
    const settled = panel.locator('[data-team-scene-webgl="off"], canvas[data-diorama-islands]')
    await expect(settled.first()).toBeAttached({ timeout: 60_000 })
    const webgl = await panel
      .locator('[data-team-scene-webgl]')
      .getAttribute('data-team-scene-webgl')
    test.skip(webgl !== 'on', `WebGL is ${webgl} on this host: Figures draws its 2D fallback`)
    await expandHomeScene(orcaPage)
    await setTheme(orcaPage, 'dark')
    const stage = panel.locator('[data-team-scene-diorama]')
    const canvas = panel.locator('canvas[data-diorama-islands]')
    await expect(canvas).not.toHaveAttribute('data-diorama-islands', '1', {
      timeout: 30_000
    })
    await expect(canvas).toHaveAttribute('data-scene-steward', 'post', {
      timeout: 30_000
    })
    const shoot = (name: string) => stage.screenshot({ path: testInfo.outputPath(`${name}.png`) })
    await shoot('figures-1-post')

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
    const leg = (value: string | RegExp, timeout: number) =>
      expect(canvas).toHaveAttribute('data-diorama-steward-leg', value, {
        timeout
      })
    await expect(canvas).toHaveAttribute('data-scene-steward', 'visit', {
      timeout: 60_000
    })
    // Why board or row: boarding lasts under a second, and the poll may land just after it.
    await leg(/^(board|row)$/, 90_000)
    await shoot('figures-2-boarding')
    await leg('row', 60_000)
    await orcaPage.waitForTimeout(1_000)
    await shoot('figures-3-mid-water')
    // Reached the member: the steward stands by Yoshi and says its raise.
    await leg('tell', 90_000)
    await expect(stage.locator('[data-scene-bubble="steward"]')).toBeVisible({
      timeout: 10_000
    })
    await shoot('figures-4-beside-member')
    // Returned: it rows home and stands at its post again.
    await leg(/^back-/, 30_000)
    await leg('', 120_000)
    await expect(canvas).toHaveAttribute('data-scene-steward', 'post')
    await shoot('figures-5-back-at-post')
  } finally {
    dispose()
  }
})

// ORCA-1692: in every scene at rest the steward is busy at a fixed place, never idle in a passage.
test('every scene at rest, with and without Jev, in both themes', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(600_000)
  const { dispose } = await openOfficeTeam(electronApp, orcaPage, {
    members: base()
  })
  try {
    const panel = agentHome(orcaPage)
    await setWindowWidth(electronApp, orcaPage, 1440)
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.setRightSidebarOpen(true)
      state.setRightSidebarTab('agent')
      state.setRightSidebarWidth(4000)
    })
    await openLeadHome(orcaPage)
    await expandHomeScene(orcaPage)
    const scenes = [
      ['office-3d', { style: 'office', diorama: true, quality: 'high' }],
      ['office-2d', { style: 'office', diorama: false, quality: 'low' }],
      ['pixel', { style: 'pixel' }],
      ['figures', { style: 'figures', diorama: true, quality: 'high' }]
    ] as const
    for (const [name, look] of scenes) {
      await writeSettings(orcaPage, {
        orchestratorGame: { scene: 'quest', panel: { look: 'game', ...look } }
      })
      for (const [label, jev] of [
        ['alone', undefined],
        ['jev', 'Two members wait on review.']
      ] as const) {
        await seedOfficeTeam(electronApp, { members: base(), jev })
        const scene = panel.locator('[data-team-scene]').first()
        await expect(scene).toBeVisible({ timeout: 30_000 })
        for (const theme of THEMES) {
          await setTheme(orcaPage, theme)
          await orcaPage.waitForTimeout(1_200)
          await scene.screenshot({
            path: testInfo.outputPath(`rest-${name}-${label}-${theme}.png`)
          })
        }
      }
    }
  } finally {
    dispose()
  }
})

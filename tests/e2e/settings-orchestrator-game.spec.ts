import type { ElectronApplication, Locator, Page, TestInfo } from '@stablyai/playwright-test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { setTheme, setWindowWidth, THEMES, WIDTHS } from './helpers/settings-window'
import type { GlobalSettings } from '../../src/shared/global-settings-types'
import {
  byScenePhase,
  sceneFile,
  sceneLook
} from '../../src/shared/__fixtures__/orchestrator-game-scene'
import { writeSettings } from './helpers/settings-write'

async function savedGameSettings(
  page: Page
): Promise<Pick<GlobalSettings, 'orchestratorGame' | 'orchestratorGameProjects'>> {
  return page.evaluate(async () => {
    const settings = await window.api.settings.get()
    return {
      orchestratorGame: settings.orchestratorGame,
      orchestratorGameProjects: settings.orchestratorGameProjects
    }
  })
}

async function shootAll(
  app: ElectronApplication,
  page: Page,
  testInfo: TestInfo,
  name: string,
  section: ReturnType<Page['locator']>
): Promise<void> {
  for (const theme of THEMES) {
    await setTheme(page, theme)
    for (const width of WIDTHS) {
      await setWindowWidth(app, page, width)
      await section.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}-${width}.png`) })
    }
  }
}

/** Why: the band is off by default (ORCA-1148), and a band that is on keeps the Scene row in any look. */
async function showBand(page: Page): Promise<void> {
  await writeSettings(page, { orchestratorGame: { band: true } })
}

// Why: the seeded repo is shared by the worker; a test's orca.yaml or scene files must not reach the next test.
test.afterEach(({ testRepoPath }) => {
  rmSync(join(testRepoPath, 'orca.yaml'), { force: true })
  rmSync(join(testRepoPath, '.orca', 'scenes'), { recursive: true, force: true })
})

test('global and per-project Agent Teams game settings persist and render at every width', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)

  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  })
  const globalSection = orcaPage.getByRole('combobox', { name: 'Default view' }).first()
  await expect(globalSection).toBeVisible({ timeout: 15_000 })

  await globalSection.click()
  // Why every option: Settings must list the shared view table, in order, with its costs.
  await expect(orcaPage.getByRole('option')).toHaveText([
    'Off · light',
    'Flat · light',
    'Zen · medium',
    '2D classic · medium',
    '2D hd · heavy'
  ])
  await orcaPage.getByRole('option', { name: 'Zen · medium' }).click()
  await orcaPage.getByRole('switch', { name: 'Rewards' }).click()
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGame)
    .toEqual({ mode: 'zen', rewards: false, band: true })
  const show = orcaPage.getByRole('switch', { name: 'Show the game' }).first()
  await show.click()
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGame)
    .toEqual({ mode: 'zen', rewards: false, band: true, show: false })
  // Why gone, not disabled: with the game hidden only its gate is in use (ORCA-1112).
  await expect(orcaPage.getByRole('switch', { name: 'Rewards' })).toHaveCount(0)
  await expect(globalSection).toHaveCount(0)
  await show.click()
  await expect(globalSection).toHaveText('Zen · medium')
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGame)
    .toEqual({ mode: 'zen', rewards: false, band: true, show: true })

  await shootAll(electronApp, orcaPage, testInfo, 'global', globalSection)

  await setWindowWidth(electronApp, orcaPage, 1440)
  const repoId = await orcaPage.evaluate(() => window.__store!.getState().repos[0]?.id ?? null)
  expect(repoId, 'the harness seeds one repo').not.toBeNull()
  await orcaPage.evaluate((id) => {
    const state = window.__store!.getState()
    state.openSettingsTarget({ pane: 'repo', repoId: id })
    state.openSettingsPage()
  }, repoId)

  const projectView = orcaPage.getByRole('combobox', { name: 'Default view' }).first()
  await expect(projectView).toBeVisible({ timeout: 15_000 })
  await expect(orcaPage.getByText('Zen · global setting')).toBeVisible()
  await expect(orcaPage.getByText('On · global setting').first()).toBeVisible()

  await projectView.click()
  // Why no band here: picking Zen above already turned it on globally, so this layer needs none.
  await orcaPage.getByRole('option', { name: '2D hd · heavy' }).click()
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGameProjects)
    .toEqual({ [repoId as string]: { mode: 'on', render: 'hd' } })
  await expect(orcaPage.getByText('2D hd · this machine')).toBeVisible()

  await orcaPage
    .getByRole('radiogroup', { name: 'Show the game' })
    .getByRole('radio', { name: 'Off' })
    .click()
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGameProjects)
    .toEqual({ [repoId as string]: { mode: 'on', render: 'hd', show: false } })
  await expect(orcaPage.getByText('Off · this machine').first()).toBeVisible()
  await expect(projectView).toHaveCount(0)

  await shootAll(
    electronApp,
    orcaPage,
    testInfo,
    'project',
    orcaPage.getByRole('radiogroup', { name: 'Show the game' })
  )
})

const SPACE_PACK = {
  pluginKey: 'acme.space',
  consentFingerprint: 'sha256-e2e',
  name: 'Space Pack',
  version: '1.0.0',
  publisher: 'acme',
  status: 'idle',
  needsReconsent: false,
  isDev: false,
  official: false,
  bundled: false,
  capabilities: [],
  panels: [],
  commands: [],
  hasWorker: false,
  restarts: 0,
  gameScenes: ['acme.space/orbit']
}

/** The global Scene picker with Space Pack served by plugins:list, as a real install would. */
async function openScenePicker(app: ElectronApplication, page: Page) {
  await waitForSessionReady(page)
  // Why: a real install needs the plugin system and consent; the picker only reads plugins:list.
  await app.evaluate(({ ipcMain, BrowserWindow }, plugin) => {
    ipcMain.removeHandler('plugins:list')
    ipcMain.handle('plugins:list', async () => [plugin])
    BrowserWindow.getAllWindows()[0]?.webContents.send('plugins:changed', {})
  }, SPACE_PACK)
  await page.evaluate(() => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  })
  const scene = page.getByRole('combobox', { name: 'Scene' }).first()
  await expect(scene).toBeVisible({ timeout: 15_000 })
  return scene
}

/** Opens `scene`'s list in `theme` at every width and captures `<name>-<theme>-<width>.png`. */
async function shootOpenList(
  app: ElectronApplication,
  page: Page,
  testInfo: TestInfo,
  name: string,
  theme: (typeof THEMES)[number],
  scene: Locator,
  option: Locator
): Promise<void> {
  await setTheme(page, theme)
  for (const width of WIDTHS) {
    await setWindowWidth(app, page, width)
    await scene.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    await scene.click()
    await expect(page.getByRole('listbox')).toBeVisible()
    await expect(option).toBeVisible()
    // Why: Radix fades the list in; a mid-animation capture reads as a washed-out control.
    await page.waitForFunction(() =>
      (
        document
          .querySelector('[role="listbox"]')
          ?.parentElement?.getAnimations({ subtree: true }) ?? []
      ).every((animation) => animation.playState !== 'running')
    )
    await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}-${width}.png`) })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('listbox')).toBeHidden()
  }
}

// Why separate tests: one body with every sweep sat at 118 of its 120 s in CI (ORCA-1112).
test('the scene picker lists plugin scenes and picks one, at every width', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  const scene = await openScenePicker(electronApp, orcaPage)
  await expect(scene).toHaveText('Quest (built-in)')
  await scene.click()
  await orcaPage.getByRole('option', { name: 'orbit · Space Pack' }).click()
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGame)
    .toEqual({ scene: 'acme.space/orbit' })
  await expect(scene).toHaveText('orbit · Space Pack')
  await shootAll(electronApp, orcaPage, testInfo, 'scene-picked', scene)
})

for (const theme of THEMES) {
  test(`the scene picker list renders open at every width, ${theme}`, async ({
    electronApp,
    orcaPage
  }, testInfo) => {
    const scene = await openScenePicker(electronApp, orcaPage)
    const option = orcaPage.getByRole('option', { name: 'orbit · Space Pack' })
    await shootOpenList(electronApp, orcaPage, testInfo, 'scene-open', theme, scene, option)
  })
}

test('the scene picker keeps an uninstalled id and renders it at every width', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  const scene = await openScenePicker(electronApp, orcaPage)
  await writeSettings(orcaPage, { orchestratorGame: { scene: 'acme.gone/orbit' } })
  await expect(scene).toHaveText('acme.gone/orbit (not installed)')
  await shootAll(electronApp, orcaPage, testInfo, 'scene-missing', scene)
})

test('the game section says it is for Claude Agent Teams only, and hiding the game drops the band group', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await showBand(orcaPage)
  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  })
  const heading = orcaPage.getByRole('heading', { name: 'Agent Teams game' }).first()
  await expect(heading).toBeVisible({ timeout: 15_000 })
  await expect(
    orcaPage.getByText('Applies only to Claude Agent Teams panes.', { exact: false }).first()
  ).toBeVisible()
  const bandGroup = orcaPage.locator('[data-game-group="band"]')
  await expect(bandGroup).toHaveCount(1)
  // ORCA-1633: no pane draws a scene since ORCA-1048, so the band group draws no preview.
  await expect(bandGroup.locator('[data-slot="game-scene-preview"]')).toHaveCount(0)
  await shootAll(electronApp, orcaPage, testInfo, 'section', heading)

  await setWindowWidth(electronApp, orcaPage, 1440)
  await orcaPage.getByRole('switch', { name: 'Show the game' }).first().click()
  await expect(bandGroup).toHaveCount(0)
  await heading.evaluate((element) => element.scrollIntoView({ block: 'start' }))
  await orcaPage.screenshot({ path: testInfo.outputPath('section-game-off-1440.png') })
})

test("a project's scene file is stored when valid, says why when not, and renders at every width", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await showBand(orcaPage)
  const repo = await orcaPage.evaluate(() => {
    const first = window.__store!.getState().repos[0]
    return first ? { id: first.id, path: first.path } : null
  })
  expect(repo, 'the harness seeds one repo').not.toBeNull()
  const { id: repoId, path: repoPath } = repo as { id: string; path: string }
  mkdirSync(join(repoPath, '.orca', 'scenes'), { recursive: true })
  const pet = {
    name: 'Sprout',
    frames: [['PPPP', 'P..P']],
    happy: ['PPPP', 'PPPP'],
    colors: { P: '#00ff7f' }
  }
  writeFileSync(
    join(repoPath, '.orca', 'scenes', 'space.json'),
    JSON.stringify(
      sceneFile({ looks: byScenePhase({ ...sceneLook, skyTop: '#ff00ff' }), cast: { pet } }),
      null,
      2
    )
  )
  writeFileSync(
    join(repoPath, '.orca', 'scenes', 'broken.json'),
    JSON.stringify(sceneFile({ band: 1 }))
  )

  await orcaPage.evaluate((id) => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'repo', repoId: id })
    state.openSettingsPage()
  }, repoId)
  const scene = orcaPage.getByRole('combobox', { name: 'Scene' }).first()
  await expect(scene).toBeVisible({ timeout: 15_000 })
  await scene.click()
  await orcaPage.getByRole('option', { name: 'Custom file…' }).click()

  const path = orcaPage.getByRole('textbox', { name: 'Scene file' })
  await expect(path).toBeVisible()
  await expect(orcaPage.getByRole('button', { name: 'Choose file…' })).toBeVisible()
  await expect(orcaPage.getByRole('button', { name: 'Create from Quest (built-in)' })).toBeVisible()
  await path.fill('.orca/scenes/space.json')
  await path.press('Enter')
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGameProjects)
    .toEqual({ [repoId]: { sceneFile: '.orca/scenes/space.json' } })

  await expect(orcaPage.getByText('.orca/scenes/space.json · this machine')).toBeVisible()
  await shootAll(electronApp, orcaPage, testInfo, 'scene-file-valid', path)

  await setWindowWidth(electronApp, orcaPage, 1440)
  await path.fill('.orca/scenes/broken.json')
  await path.press('Enter')
  const alert = orcaPage.getByRole('alert').filter({ hasText: "This file can't be drawn" })
  await expect(alert).toContainText('so the game draws Quest: band: ')
  await expect(
    orcaPage.getByText('Until the scene file is valid, the game draws Quest.')
  ).toBeVisible()
  await shootAll(electronApp, orcaPage, testInfo, 'scene-file-invalid', path)
})

/** The project page's Scene picker with one scene file, deep-space.json, in the repo. */
async function openProjectScenePicker(page: Page) {
  await waitForSessionReady(page)
  await showBand(page)
  const repo = await page.evaluate(() => {
    const first = window.__store!.getState().repos[0]
    return first ? { id: first.id, path: first.path } : null
  })
  expect(repo, 'the harness seeds one repo').not.toBeNull()
  const { id: repoId, path: repoPath } = repo as { id: string; path: string }
  mkdirSync(join(repoPath, '.orca', 'scenes'), { recursive: true })
  writeFileSync(
    join(repoPath, '.orca', 'scenes', 'deep-space.json'),
    JSON.stringify(sceneFile({ looks: byScenePhase({ ...sceneLook, skyTop: '#ff00ff' }) }), null, 2)
  )
  await page.evaluate((id) => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'repo', repoId: id })
    state.openSettingsPage()
  }, repoId)
  const scene = page.getByRole('combobox', { name: 'Scene' }).first()
  await expect(scene).toBeVisible({ timeout: 15_000 })
  return { scene, repoId }
}

// Why apart from the open lists: with them this test sat at 104 of its 120 s in CI (ORCA-1112).
test("the project's scene files are listed in the Scene picker and picking one selects it", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  const { scene, repoId } = await openProjectScenePicker(orcaPage)
  await scene.click()
  await orcaPage.getByRole('option', { name: 'deep-space (custom)' }).click()
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGameProjects)
    .toEqual({ [repoId]: { sceneFile: '.orca/scenes/deep-space.json' } })
  await expect(scene).toHaveText('deep-space (custom)')
  await shootAll(electronApp, orcaPage, testInfo, 'scene-file-listed', scene)
})

for (const theme of THEMES) {
  test(`the project's scene files list renders open at every width, ${theme}`, async ({
    electronApp,
    orcaPage
  }, testInfo) => {
    const { scene } = await openProjectScenePicker(orcaPage)
    const option = orcaPage.getByRole('option', { name: 'deep-space (custom)' })
    await shootOpenList(electronApp, orcaPage, testInfo, 'scene-files-open', theme, scene, option)
  })
}

test("the project lead shows orca.yaml's values, overrides them on this machine and renders at every width", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  const repo = await orcaPage.evaluate(() => {
    const first = window.__store!.getState().repos[0]
    return first ? { id: first.id, path: first.path } : null
  })
  expect(repo, 'the harness seeds one repo').not.toBeNull()
  const { id: repoId, path: repoPath } = repo as { id: string; path: string }
  writeFileSync(
    join(repoPath, 'orca.yaml'),
    'orchestratorGame:\n  orchestrator:\n    autostart: true\n    cap: 6\n    memberNames: [Mario, Luigi]\n'
  )

  await orcaPage.evaluate((id) => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'repo', repoId: id })
    state.openSettingsPage()
  }, repoId)
  const lead = orcaPage.locator('[data-slot="game-lead-settings"]')
  await expect(lead).toBeVisible({ timeout: 15_000 })
  await expect(lead.getByText('On · from orca.yaml')).toBeVisible()
  await expect(lead.getByText('6 · from orca.yaml')).toBeVisible()
  await expect(lead.getByText('claude · default')).toBeVisible()

  await lead
    .getByRole('radiogroup', { name: 'Start as lead' })
    .getByRole('radio', { name: 'Off' })
    .click()
  const model = lead.getByRole('textbox', { name: 'Model' })
  await model.fill('opus')
  await model.press('Enter')
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGameProjects)
    .toEqual({ [repoId]: { orchestrator: { autostart: false, model: 'opus' } } })
  await expect(lead.getByText('Off · this machine')).toBeVisible()
  await expect(lead.getByText('opus · this machine')).toBeVisible()

  await expect(lead.getByText('Most free quota · default')).toBeVisible()
  await lead
    .getByRole('radiogroup', { name: 'Member accounts' })
    .getByRole('radio', { name: "Orca's" })
    .click()
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGameProjects)
    .toEqual({
      [repoId]: { orchestrator: { autostart: false, model: 'opus', accounts: 'default' } }
    })
  await expect(lead.getByText("Orca's account · this machine")).toBeVisible()

  const cap = lead.getByRole('textbox', { name: 'Member cap' })
  await cap.fill('400')
  await cap.press('Enter')
  await expect(lead.getByRole('alert')).toHaveText('Enter a whole number from 1 to 100.')
  expect((await savedGameSettings(orcaPage)).orchestratorGameProjects).toEqual({
    [repoId]: { orchestrator: { autostart: false, model: 'opus', accounts: 'default' } }
  })

  // Why: member names live in their own Names section since #1378 (ORCA-1313).
  const namesSection = orcaPage.locator('[data-slot="game-names-settings"]')
  await expect(namesSection.getByText('Mario, Luigi · from orca.yaml')).toBeVisible()
  const names = namesSection.getByRole('textbox', { name: 'Member names' })
  await names.fill('Arthur, Merlin, Morgana')
  await names.press('Enter')
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGameProjects)
    .toEqual({
      [repoId]: {
        orchestrator: {
          autostart: false,
          model: 'opus',
          accounts: 'default',
          memberNames: ['Arthur', 'Merlin', 'Morgana']
        }
      }
    })
  await expect(namesSection.getByText('Arthur, Merlin, Morgana · this machine')).toBeVisible()

  const askFirst = lead.getByRole('radiogroup', { name: 'Ask before resuming' })
  await askFirst.getByRole('radio', { name: 'On' }).click()
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGameProjects)
    .toMatchObject({ [repoId]: { orchestrator: { askBeforeResume: true } } })

  const yamlOnly = lead.getByText('The launch prompt and the project', { exact: false })
  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    for (const width of WIDTHS) {
      await setWindowWidth(electronApp, orcaPage, width)
      // Why: a lead field must never be wider than the section it sits in.
      const overflow = await lead.evaluate((section) => {
        const right = section.getBoundingClientRect().right
        return Array.from(section.querySelectorAll('input, [role="radiogroup"]'))
          .map((element) => element.getBoundingClientRect().right - right)
          .filter((excess) => excess > 0.5)
      })
      expect(overflow, `a lead control overflows its section at ${width}px`).toEqual([])
      await lead.evaluate((element) => element.scrollIntoView({ block: 'start' }))
      await orcaPage.screenshot({ path: testInfo.outputPath(`lead-top-${theme}-${width}.png`) })
      await yamlOnly.evaluate((element) => element.scrollIntoView({ block: 'end' }))
      await orcaPage.screenshot({ path: testInfo.outputPath(`lead-end-${theme}-${width}.png`) })
      await names.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await orcaPage.screenshot({ path: testInfo.outputPath(`lead-names-${theme}-${width}.png`) })
      await askFirst.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await orcaPage.screenshot({ path: testInfo.outputPath(`lead-resume-${theme}-${width}.png`) })
    }
  }
})

test("the project lead's member cap follows Orca's machine when no layer sets one", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  const repoId = await orcaPage.evaluate(() => window.__store!.getState().repos[0]?.id ?? null)
  expect(repoId, 'the harness seeds one repo').not.toBeNull()
  // Why a bigger host than the runner's: a 16 GB / 8-core runner gets the old fixed 4 either way.
  const real = await orcaPage.evaluate(() => window.api.memory.getSnapshot())
  const big = { ...real, host: { ...real.host, totalMemory: 64 * 1024 ** 3, cpuCoreCount: 12 } }
  await electronApp.evaluate(({ ipcMain }, snapshot) => {
    ipcMain.removeHandler('memory:getSnapshot')
    ipcMain.handle('memory:getSnapshot', async () => snapshot)
  }, big)
  await orcaPage.evaluate(() => window.__store!.getState().fetchMemorySnapshot())

  await orcaPage.evaluate((id) => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'repo', repoId: id as string })
    state.openSettingsPage()
  }, repoId)
  const lead = orcaPage.locator('[data-slot="game-lead-settings"]')
  await expect(lead).toBeVisible({ timeout: 15_000 })
  await expect(lead.getByText('6 · default')).toBeVisible()
  const cap = lead.getByRole('textbox', { name: 'Member cap' })
  await expect(cap).toHaveAttribute('placeholder', '6')

  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    for (const width of WIDTHS) {
      await setWindowWidth(electronApp, orcaPage, width)
      await cap.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await orcaPage.screenshot({ path: testInfo.outputPath(`lead-cap-${theme}-${width}.png`) })
    }
  }
})

test("the project's Actions editor saves this machine's list and renders at every width", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  const repoId = await orcaPage.evaluate(() => window.__store!.getState().repos[0]?.id ?? null)
  expect(repoId, 'the harness seeds one repo').not.toBeNull()
  await orcaPage.evaluate((id) => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'repo', repoId: id })
    state.openSettingsPage()
  }, repoId)

  await expect(orcaPage.getByRole('radiogroup', { name: 'Lead buttons' })).toBeVisible({
    timeout: 15_000
  })
  await expect(orcaPage.getByRole('radiogroup', { name: 'Open links in' }).first()).toBeVisible()
  // Why "Only this machine": a new action would otherwise write orca.yaml into the shared repo.
  const editor = orcaPage.locator('[data-slot="game-actions-settings"]')
  const form = editor.locator('[data-slot="game-action-form"]')
  for (const [label, prompt] of [
    ['Test runs', 'Have members run the Tambora test runs of my QA tickets'],
    ['Daily log', 'Write the daily log of what the members did']
  ] as const) {
    await editor.getByRole('button', { name: 'New action', exact: true }).click()
    await form.getByRole('radio', { name: 'Only this machine' }).click()
    await form.getByRole('textbox', { name: /^Button name/ }).fill(label)
    await form.getByRole('textbox', { name: /^What it asks the lead/ }).fill(prompt)
    await form.getByRole('button', { name: 'Create action' }).click()
    await expect(form).toHaveCount(0)
  }
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGameProjects)
    .toEqual({
      [repoId as string]: {
        machineActions: [
          {
            label: 'Daily log',
            command: 'daily-log',
            prompt: 'Write the daily log of what the members did',
            icon: 'ship',
            pin: true
          },
          {
            label: 'Test runs',
            command: 'test-runs',
            prompt: 'Have members run the Tambora test runs of my QA tickets',
            icon: 'ship',
            pin: true
          }
        ]
      }
    })

  // A command a lead button already uses shows the inline error the screenshots should carry.
  await editor.getByRole('button', { name: 'New action', exact: true }).click()
  await form.getByRole('textbox', { name: /^Button name/ }).fill('Runs')
  await form.getByRole('textbox', { name: /^Command/ }).fill('wave')
  await form.getByRole('radio', { name: 'MCP tool' }).click()
  await form.getByRole('textbox', { name: /^MCP server/ }).fill('tambora')
  await form.getByRole('textbox', { name: /^Tool/ }).fill('list_test_runs')
  await form.getByRole('button', { name: 'Create action' }).click()
  await expect(form.getByRole('alert')).toHaveText('/wave already exists.')

  await shootAll(electronApp, orcaPage, testInfo, 'actions', editor)
  // Why a box check: at phone widths the editor is taller than the window, so no shot holds all of it.
  for (const width of WIDTHS) {
    await setWindowWidth(electronApp, orcaPage, width)
    const box = await editor.boundingBox()
    expect(box?.width ?? 0, `editor fits ${width}`).toBeLessThanOrEqual(width)
  }
})

test('the time zone row persists globally and per project and renders at every width', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  })
  const zone = orcaPage.getByRole('textbox', { name: 'Time zone' }).first()
  await expect(zone).toBeVisible({ timeout: 15_000 })
  // ORCA-1633: Settings has no Render row since no pane draws a scene.
  await expect(orcaPage.getByRole('radiogroup', { name: 'Render' })).toHaveCount(0)
  await zone.fill('Mars/Olympus')
  await zone.press('Enter')
  await expect(orcaPage.getByRole('alert').filter({ hasText: 'IANA time zone' })).toBeVisible()
  await zone.fill('America/Bogota')
  await zone.press('Enter')
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGame)
    .toEqual({ timezone: 'America/Bogota' })
  await shootAll(electronApp, orcaPage, testInfo, 'timezone-global', zone)

  await setWindowWidth(electronApp, orcaPage, 1440)
  const repoId = await orcaPage.evaluate(() => window.__store!.getState().repos[0]?.id ?? null)
  expect(repoId, 'the harness seeds one repo').not.toBeNull()
  await orcaPage.evaluate((id) => {
    const state = window.__store!.getState()
    state.openSettingsTarget({ pane: 'repo', repoId: id })
    state.openSettingsPage()
  }, repoId)
  await expect(orcaPage.getByText('America/Bogota · global setting', { exact: true })).toBeVisible({
    timeout: 15_000
  })
  const projectZone = orcaPage.getByRole('textbox', { name: 'Time zone' }).first()
  await projectZone.fill('Europe/Madrid')
  await projectZone.press('Enter')
  await expect
    .poll(async () => (await savedGameSettings(orcaPage)).orchestratorGameProjects)
    .toEqual({ [repoId as string]: { timezone: 'Europe/Madrid' } })
  await expect(orcaPage.getByText('Europe/Madrid · this machine', { exact: true })).toBeVisible()
  await shootAll(electronApp, orcaPage, testInfo, 'timezone-project', projectZone)
})

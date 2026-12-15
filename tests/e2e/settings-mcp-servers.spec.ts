import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

// ORCA-1698: Settings > MCP servers lists the servers the agents' own configs name.
test.use({ seedTestRepo: false })

const WIDTHS = [1280, 900] as const

test('lists the servers found in Claude and Codex, with the project a server is scoped to', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  const { home, claudeDir } = await electronApp.evaluate(({ app }) => ({
    home: app.getPath('home'),
    claudeDir: process.env.CLAUDE_CONFIG_DIR?.trim() || null
  }))
  // Why: the seed overwrites .claude.json, so it must land in the e2e home, never a real account (ORCA-1715).
  expect(claudeDir, 'the app must not inherit the runner Claude home').toBeNull()
  const claudeFile = path.join(home, '.claude.json')
  mkdirSync(path.dirname(claudeFile), { recursive: true })
  writeFileSync(
    claudeFile,
    JSON.stringify({
      mcpServers: {
        tambora: { command: 'uvx', args: ['tambora-mcp', '--token', 'sk-secret-token'] },
        plane: { type: 'http', url: 'https://plane.example.com/mcp?key=sk-secret-token' }
      },
      projects: {
        '/work/helpdesk_netsat': { mcpServers: { 'local-db': { command: 'node' } } }
      }
    })
  )
  const codexDir = path.join(home, '.codex')
  mkdirSync(codexDir, { recursive: true })
  writeFileSync(
    path.join(codexDir, 'config.toml'),
    '[mcp_servers.docs]\ncommand = "npx"\n[mcp_servers.docs.env]\nTOKEN = "sk-secret-token"\n'
  )

  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.openSettingsTarget({ pane: 'mcp-servers', repoId: null })
    state.openSettingsPage()
  })

  const pane = orcaPage
    .locator('section')
    .filter({ has: orcaPage.getByRole('heading', { name: 'MCP servers' }) })
  await expect(pane.getByText('Servers found in Claude: 3, Codex: 1')).toBeVisible({
    timeout: 15_000
  })
  for (const name of ['tambora', 'plane', 'local-db', 'docs']) {
    await expect(pane.getByText(name, { exact: true })).toBeVisible()
  }
  await expect(pane.getByText('Claude · Only in helpdesk_netsat')).toBeVisible()
  await expect(orcaPage.getByText('sk-secret-token')).toHaveCount(0)

  for (const theme of ['light', 'dark'] as const) {
    await writeSettings(orcaPage, { theme })
    for (const width of WIDTHS) {
      await electronApp.evaluate(({ BrowserWindow }, w) => {
        BrowserWindow.getAllWindows()[0]?.setSize(w, 800)
      }, width)
      await expect(pane.getByText('tambora', { exact: true })).toBeVisible()
      await orcaPage.screenshot({ path: testInfo.outputPath(`mcp-servers-${theme}-${width}.png`) })
    }
  }
})

test('Yours: adds from the catalog and as a custom server, edits and removes, and keeps the token out of the page', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  const store = await electronApp.evaluate(
    ({ app }) => `${app.getPath('userData')}/mcp-servers.json`
  )
  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.openSettingsTarget({ pane: 'mcp-servers', repoId: null })
    state.openSettingsPage()
  })
  const add = orcaPage.getByRole('button', { name: 'Add a server' })
  await expect(add).toBeVisible({ timeout: 15_000 })
  const yours = orcaPage
    .locator('section')
    .filter({ has: orcaPage.getByRole('heading', { name: 'Yours' }) })
  await expect(yours.getByRole('button', { name: 'Refresh' })).toBeVisible()
  const dialog = orcaPage.getByRole('dialog')
  // Why opacity, not getAnimations(): the capture must show the dialog after its fade-in, and an
  // animation list read too early is empty.
  const settled = async (): Promise<void> => {
    await expect
      .poll(() => dialog.evaluate((node) => getComputedStyle(node).opacity), { timeout: 5_000 })
      .toBe('1')
    await dialog.evaluate((node) =>
      Promise.allSettled(node.getAnimations({ subtree: true }).map((one) => one.finished))
    )
  }
  const catalogRow = (name: string) =>
    dialog.locator('li').filter({ has: orcaPage.getByText(name, { exact: true }) })

  // ORCA-1731: the catalog in categories, as the owner reviews it in light and dark.
  await add.click()
  await expect(dialog.getByText('Add an MCP server')).toBeVisible()
  for (const name of ['GitHub', 'Vercel', 'Linear', 'Notion', 'Datadog', 'Context7']) {
    await expect(dialog.getByText(name, { exact: true })).toBeVisible()
  }
  await expect(dialog.getByRole('radio', { name: 'Coding' })).toBeVisible()
  for (const theme of ['light', 'dark'] as const) {
    await writeSettings(orcaPage, { theme })
    for (const width of WIDTHS) {
      await electronApp.evaluate(({ BrowserWindow }, w) => {
        BrowserWindow.getAllWindows()[0]?.setSize(w, 800)
      }, width)
      await expect(catalogRow('Vercel')).toBeVisible()
      await settled()
      await orcaPage.screenshot({
        path: testInfo.outputPath(`mcp-add-catalog-${theme}-${width}.png`)
      })
    }
  }
  await writeSettings(orcaPage, { theme: 'light' })
  await dialog.getByLabel('Search servers').fill('verc')
  await expect(catalogRow('Notion')).toHaveCount(0)
  await catalogRow('Vercel').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(yours.getByText('vercel', { exact: true })).toBeVisible()
  expect(JSON.parse(readFileSync(store, 'utf8')).servers).toEqual([
    expect.objectContaining({ name: 'vercel', transport: 'http', url: 'https://mcp.vercel.com' })
  ])

  // GitHub takes a token: Custom server opens with its header, hidden until shown.
  await add.click()
  await catalogRow('GitHub').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(dialog.getByText('Custom server')).toBeVisible()
  await expect(dialog.getByLabel('Server URL', { exact: true })).toHaveValue(
    'https://api.githubcopilot.com/mcp/'
  )
  const token = dialog.getByLabel('header value 1')
  await token.fill('ghp_secret-token-0123456789')
  await expect(token).toHaveAttribute('type', 'password')
  for (const theme of ['light', 'dark'] as const) {
    await writeSettings(orcaPage, { theme })
    await settled()
    await orcaPage.screenshot({ path: testInfo.outputPath(`mcp-add-github-${theme}.png`) })
  }
  await writeSettings(orcaPage, { theme: 'light' })
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(yours.getByText('github', { exact: true })).toBeVisible()
  expect(readFileSync(store, 'utf8')).toContain('Bearer ghp_secret-token-0123456789')

  // Custom server: one pasted start command, then its token under Edit details.
  await add.click()
  await dialog.getByRole('button', { name: 'Custom server' }).first().click()
  await dialog.getByLabel('Server URL, start command or config').fill('npx -y plane-mcp')
  await dialog.getByRole('button', { name: 'Edit details' }).click()
  await dialog.getByLabel('Server name').fill('plane-yours')
  await dialog.getByRole('button', { name: '+ Add variable' }).click()
  await dialog.getByLabel('variable name 1').fill('PLANE_API_KEY')
  await dialog.getByLabel('variable value 1').fill('sk-secret-token-0123456789')
  await settled()
  await orcaPage.screenshot({ path: testInfo.outputPath('mcp-add-custom-details.png') })
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(yours.getByText('plane-yours', { exact: true })).toBeVisible()
  await expect(yours.getByText('npx -y plane-mcp')).toBeVisible()
  expect(readFileSync(store, 'utf8')).toContain('sk-secret-token-0123456789')
  if (process.platform !== 'win32') {
    expect(statSync(store).mode & 0o777).toBe(0o600)
  }
  await expect(orcaPage.getByText(/secret-token/)).toHaveCount(0)
  await orcaPage.screenshot({ path: testInfo.outputPath('mcp-yours-list.png') })

  await orcaPage.getByRole('button', { name: 'Actions for plane-yours' }).click()
  await orcaPage.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(dialog.getByText('Edit plane-yours')).toBeVisible()
  await expect(dialog.getByLabel('variable value 1')).toHaveValue('')
  await expect(orcaPage.getByText(/secret-token/)).toHaveCount(0)
  await dialog.getByLabel('Server name').fill('plane-renamed')
  await expect(orcaPage.getByRole('menu')).toHaveCount(0)
  await settled()
  await orcaPage.screenshot({ path: testInfo.outputPath('mcp-yours-edit.png') })
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(yours.getByText('plane-renamed', { exact: true })).toBeVisible()
  // Why: the saved value stayed hidden, so an unchanged edit must keep the real token on disk.
  expect(readFileSync(store, 'utf8')).toContain('sk-secret-token-0123456789')

  await orcaPage.getByRole('button', { name: 'Actions for plane-renamed' }).click()
  await orcaPage.getByRole('menuitem', { name: 'Remove' }).click()
  await orcaPage.getByRole('button', { name: 'Remove' }).last().click()
  await expect(yours.getByText('plane-renamed', { exact: true })).toHaveCount(0)
  expect(
    JSON.parse(readFileSync(store, 'utf8')).servers.map((one: { name: string }) => one.name)
  ).toEqual(['vercel', 'github'])
})

test('Move all to Orca moves the global servers into Yours after a backup next to each config', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  const { home, claudeDir, userData } = await electronApp.evaluate(({ app }) => ({
    home: app.getPath('home'),
    userData: app.getPath('userData'),
    claudeDir: process.env.CLAUDE_CONFIG_DIR?.trim() || null
  }))
  // Why: the seed is rewritten by the move, so it must live in the e2e home, never a real account.
  expect(claudeDir, 'the app must not inherit the runner Claude home').toBeNull()
  const claudeFile = path.join(home, '.claude.json')
  const claudeSeed = JSON.stringify({
    numStartups: 3,
    mcpServers: { plane: { command: 'npx', args: ['-y', 'plane-mcp'], env: { KEY: 'sk-move-1' } } },
    projects: { '/work/shop': { mcpServers: { 'local-db': { command: 'node' } } } }
  })
  writeFileSync(claudeFile, claudeSeed)
  const codexDir = path.join(home, '.codex')
  mkdirSync(codexDir, { recursive: true })
  const codexFile = path.join(codexDir, 'config.toml')
  const codexSeed =
    'model = "gpt-5"\n\n[mcp_servers.docs]\ncommand = "uvx"\n\n[mcp_servers.docs.env]\nDOCS = "sk-move-2"\n'
  writeFileSync(codexFile, codexSeed)

  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.openSettingsTarget({ pane: 'mcp-servers', repoId: null })
    state.openSettingsPage()
  })
  const moveAll = orcaPage.getByRole('button', { name: 'Move all to Orca' })
  await expect(moveAll).toBeVisible({ timeout: 15_000 })
  // Why 2: plane and docs are global; local-db is scoped to a project and has no Move button.
  await expect(orcaPage.getByRole('button', { name: 'Move to Orca' })).toHaveCount(2)
  const confirm = orcaPage.getByRole('alertdialog').or(orcaPage.getByRole('dialog'))
  const settled = (): Promise<unknown> =>
    confirm
      .first()
      .evaluate((node) =>
        Promise.allSettled(node.getAnimations({ subtree: true }).map((one) => one.finished))
      )

  // Why twice: the owner reviews the confirm in light and dark; a decline moves nothing.
  for (const theme of ['light', 'dark'] as const) {
    await writeSettings(orcaPage, { theme })
    await moveAll.click()
    await expect(confirm.getByText('Move 2 servers to Orca?')).toBeVisible()
    await expect(confirm.getByText(/removed from Claude's and Codex's config/)).toBeVisible()
    await settled()
    await orcaPage.screenshot({ path: testInfo.outputPath(`mcp-move-confirm-${theme}.png`) })
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(confirm).toHaveCount(0)
    expect(JSON.parse(readFileSync(claudeFile, 'utf8')).mcpServers.plane).toBeDefined()
  }
  await writeSettings(orcaPage, { theme: 'light' })
  await moveAll.click()
  await confirm.getByRole('button', { name: 'Move to Orca' }).click()

  const yours = orcaPage
    .locator('section')
    .filter({ has: orcaPage.getByRole('heading', { name: 'Yours' }) })
  await expect(yours.getByText('plane', { exact: true })).toBeVisible()
  await expect(yours.getByText('docs', { exact: true })).toBeVisible()
  await expect(orcaPage.getByText('Servers found in Claude: 1')).toBeVisible()
  // Why one short line: the notice must not dump the backup paths into the card.
  await expect(
    orcaPage.getByText('Moved plane and docs. A backup of each config was saved next to it.')
  ).toBeVisible()
  await expect(orcaPage.getByText(/orca-backup-/)).toHaveCount(0)
  await expect(orcaPage.getByText(/sk-move-/)).toHaveCount(0)
  const showBackups = orcaPage.getByRole('button', { name: 'Show backups' })
  await expect(showBackups).toBeVisible()

  const claudeAfter = JSON.parse(readFileSync(claudeFile, 'utf8'))
  expect(claudeAfter.mcpServers).toEqual({})
  expect(claudeAfter.numStartups).toBe(3)
  expect(claudeAfter.projects['/work/shop'].mcpServers['local-db']).toEqual({ command: 'node' })
  expect(readFileSync(codexFile, 'utf8')).toBe('model = "gpt-5"\n\n')
  const backupOf = (dir: string, base: string) =>
    readdirSync(dir).filter((one) => one.startsWith(`${base}.orca-backup-`))
  const [claudeBackup] = backupOf(home, '.claude.json')
  const [codexBackup] = backupOf(codexDir, 'config.toml')
  expect(readFileSync(path.join(home, claudeBackup), 'utf8')).toBe(claudeSeed)
  expect(readFileSync(path.join(codexDir, codexBackup), 'utf8')).toBe(codexSeed)
  const stored = readFileSync(path.join(userData, 'mcp-servers.json'), 'utf8')
  expect(stored).toContain('sk-move-1')
  expect(stored).toContain('sk-move-2')

  // Why finite only: a spinner's endless animation never finishes.
  const pageSettled = (): Promise<unknown> =>
    orcaPage.evaluate(() =>
      Promise.allSettled(
        document
          .getAnimations()
          .filter((one) => one.effect?.getComputedTiming().iterations !== Infinity)
          .map((one) => one.finished)
      )
    )
  for (const theme of ['light', 'dark'] as const) {
    await writeSettings(orcaPage, { theme })
    await expect(yours.getByText('plane', { exact: true })).toBeVisible()
    await orcaPage.mouse.move(0, 0)
    await orcaPage.screenshot({ path: testInfo.outputPath(`mcp-moved-${theme}.png`) })

    // Why hover: the full backup paths live only in the action's tooltip.
    // Why blur and leave first: the menu round hands focus back to the trigger, so a hover alone is not a new enter.
    await orcaPage.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await expect(async () => {
      await orcaPage.mouse.move(0, 0)
      await showBackups.hover()
      await expect(orcaPage.getByRole('tooltip')).toBeVisible({ timeout: 1500 })
    }).toPass({ timeout: 10_000 })
    await expect(orcaPage.getByRole('tooltip')).toContainText('.claude.json.orca-backup-')
    await expect(orcaPage.getByRole('tooltip')).toContainText('config.toml.orca-backup-')
    await pageSettled()
    await orcaPage.screenshot({ path: testInfo.outputPath(`mcp-moved-tooltip-${theme}.png`) })

    // Why not a click on an item: it would open the runner's file manager.
    await showBackups.click()
    await expect(orcaPage.getByRole('menuitem', { name: 'Claude backup' })).toBeVisible()
    await expect(orcaPage.getByRole('menuitem', { name: 'Codex backup' })).toBeVisible()
    await expect(orcaPage.getByRole('tooltip')).toHaveCount(0)
    await pageSettled()
    await orcaPage.screenshot({ path: testInfo.outputPath(`mcp-moved-menu-${theme}.png`) })
    await orcaPage.keyboard.press('Escape')
    await expect(orcaPage.getByRole('menu')).toHaveCount(0)
  }
})

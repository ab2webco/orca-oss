import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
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

test('Yours: adds, edits and removes a server, keeps the token out of the page and the file private', async ({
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

  await add.click()
  const dialog = orcaPage.getByRole('dialog')
  await dialog.getByLabel('Name').fill('plane-yours')
  await dialog.getByLabel('Command', { exact: true }).fill('npx')
  await dialog.getByLabel('Arguments (one per line)').fill('-y\nplane-mcp')
  await dialog
    .getByLabel('Environment (KEY=value, one per line)')
    .fill('PLANE_API_KEY=sk-secret-token-0123456789')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(orcaPage.getByText('plane-yours', { exact: true })).toBeVisible()
  await expect(orcaPage.getByText('npx -y plane-mcp')).toBeVisible()
  expect(readFileSync(store, 'utf8')).toContain('sk-secret-token-0123456789')
  if (process.platform !== 'win32') {
    expect(statSync(store).mode & 0o777).toBe(0o600)
  }
  await orcaPage.screenshot({ path: testInfo.outputPath('mcp-yours-list.png') })

  await orcaPage.getByRole('button', { name: 'Actions for plane-yours' }).click()
  await orcaPage.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(dialog.getByLabel('Environment (KEY=value, one per line)')).toHaveValue(
    'PLANE_API_KEY=••••••6789'
  )
  await expect(orcaPage.getByText('sk-secret-token-0123456789')).toHaveCount(0)
  await dialog.getByLabel('Name').fill('plane-renamed')
  // Why allSettled: a cancelled animation rejects `finished` with AbortError, which is also settled.
  // Why: the capture must show the settled dialog, not its fade over the closing menu.
  await expect(orcaPage.getByRole('menu')).toHaveCount(0)
  await dialog.evaluate((node) =>
    Promise.allSettled(node.getAnimations({ subtree: true }).map((one) => one.finished))
  )
  await orcaPage.screenshot({ path: testInfo.outputPath('mcp-yours-edit.png') })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(orcaPage.getByText('plane-renamed', { exact: true })).toBeVisible()
  // Why: the form showed the mask, so an unchanged edit must keep the real token on disk.
  expect(readFileSync(store, 'utf8')).toContain('sk-secret-token-0123456789')

  await orcaPage.getByRole('button', { name: 'Actions for plane-renamed' }).click()
  await orcaPage.getByRole('menuitem', { name: 'Remove' }).click()
  await orcaPage.getByRole('button', { name: 'Remove' }).last().click()
  await expect(orcaPage.getByText('plane-renamed', { exact: true })).toHaveCount(0)
  expect(JSON.parse(readFileSync(store, 'utf8')).servers).toEqual([])
})

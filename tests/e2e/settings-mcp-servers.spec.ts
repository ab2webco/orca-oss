import { mkdirSync, writeFileSync } from 'node:fs'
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

test('Yours lists the servers Orca keeps, masks their tokens and reads the store again on Refresh', async ({
  electronApp,
  orcaPage
}) => {
  await waitForSessionReady(orcaPage)
  const store = await electronApp.evaluate(
    ({ app }) => `${app.getPath('userData')}/mcp-servers.json`
  )
  const entry = (name: string) => ({
    id: name,
    name,
    transport: 'stdio',
    command: 'npx',
    args: ['-y', `${name}-mcp`],
    url: '',
    env: { PLANE_API_KEY: 'sk-secret-token-0123456789' },
    headers: {}
  })
  writeFileSync(store, JSON.stringify({ servers: [entry('plane-yours')] }))
  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.openSettingsTarget({ pane: 'mcp-servers', repoId: null })
    state.openSettingsPage()
  })
  const yours = orcaPage
    .locator('section')
    .filter({ has: orcaPage.getByRole('heading', { name: 'Yours' }) })
  await expect(yours.getByText('plane-yours', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(yours.getByText('npx -y plane-yours-mcp')).toBeVisible()
  await expect(orcaPage.getByText('sk-secret-token-0123456789')).toHaveCount(0)

  // Why a file write: it stands for the store changing while the page is open.
  writeFileSync(store, JSON.stringify({ servers: [entry('docs-yours')] }))
  await yours.getByRole('button', { name: 'Refresh' }).click()
  await expect(yours.getByText('docs-yours', { exact: true })).toBeVisible()
  await expect(yours.getByText('plane-yours', { exact: true })).toHaveCount(0)
})

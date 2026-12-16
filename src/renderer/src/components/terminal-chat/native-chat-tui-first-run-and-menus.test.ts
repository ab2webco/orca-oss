import { describe, expect, it } from 'vitest'
import older from './__fixtures__/claude-2.1.345-overlays.json'
import screens from './__fixtures__/claude-2.1.348-first-run-and-menus.json'
import { readTuiScreen } from '../../../../shared/native-chat-tui-dialog'

const rows = (screen: string): [string, boolean][] =>
  readTuiScreen(screen)?.rows.map((row) => [row.label, row.selected]) ?? []

// Why (ORCA-1708): in the chat view the terminal is hidden, so each screen below waited on a key
// no one could see. Captured from Claude Code 2.1.348 in a fresh config dir.
describe('readTuiScreen: first-run screens (2.1.348)', () => {
  it('reads the first-run theme picker with its choices, the current one selected', () => {
    expect(readTuiScreen(screens.onboardingTheme)).toMatchObject({
      kind: 'themeDialog',
      title: 'Choose the text style that looks best with your terminal',
      body: ['To change this later, run /theme']
    })
    expect(rows(screens.onboardingTheme)).toEqual([
      ['Auto (match terminal)', true],
      ['Dark mode', false],
      ['Light mode', false],
      ['Dark mode (colorblind-friendly)', false],
      ['Light mode (colorblind-friendly)', false],
      ['Dark mode (ANSI colors only)', false],
      ['Light mode (ANSI colors only)', false]
    ])
  })

  it('reads the first-run sign-in methods as the login card', () => {
    const panel = readTuiScreen(screens.onboardingLogin)
    expect(panel).toMatchObject({ kind: 'login', title: 'Login' })
    expect(panel?.body).toContain('Select login method:')
    expect(rows(screens.onboardingLogin)).toEqual([
      ['Claude account with subscription', true],
      ['Anthropic Console account', false],
      ['3rd-party platform', false]
    ])
  })

  it('reads the first-run sign-in link and its code field', () => {
    const panel = readTuiScreen(screens.onboardingLoginUrl)
    expect(panel).toMatchObject({
      kind: 'login',
      url: expect.stringMatching(/^https:\/\/claude\.ai\/oauth\/authorize\?x+$/),
      input: 'Paste code here if prompted',
      back: true
    })
    expect(panel?.body).toEqual(["Browser didn't open? Use the URL below to sign in"])
  })

  it('reads the custom API key question as a dialog with both answers', () => {
    expect(readTuiScreen(screens.apiKeyDialog)).toMatchObject({
      kind: 'apiKeyDialog',
      title: 'Detected a custom API key in your environment'
    })
    expect(rows(screens.apiKeyDialog)).toEqual([
      ['Yes', false],
      ['No (recommended)', true]
    ])
  })
})

describe('readTuiScreen: any other Claude Code menu (2.1.348)', () => {
  it('reads /model with each model as a row and its description as the detail', () => {
    const panel = readTuiScreen(screens.modelMenu)
    expect(panel).toMatchObject({ kind: 'tuiMenu', title: 'Select model' })
    expect(panel?.body).toEqual([
      'Your pick is the default for new sessions. For other models, use --model.'
    ])
    expect(panel?.rows.map((row) => row.label)).toEqual([
      '1. Default (recommended) ✔',
      '2. Opus',
      '3. Fable',
      '4. Sonnet',
      '5. Haiku'
    ])
    expect(panel?.rows[1].detail).toBe(
      'Opus 5.5 · For complex work and everyday tasks · $4/$20 per Mtok'
    )
  })

  it('reads /config with its settings, the rows past the screen and Esc stepping back', () => {
    const panel = readTuiScreen(screens.configMenu)
    expect(panel).toMatchObject({ kind: 'tuiMenu', back: true, moreBelow: 22 })
    expect(panel?.rows[0]).toMatchObject({ label: 'Auto-compact', detail: 'on', selected: true })
  })

  it('reads /permissions, /theme, /hooks, /rewind and /effort', () => {
    expect(readTuiScreen(screens.permissionsMenu)?.kind).toBe('tuiMenu')
    expect(rows(screens.permissionsMenu)).toEqual([['Add a new rule…', true]])
    expect(readTuiScreen(screens.themeMenu)).toMatchObject({ kind: 'tuiMenu', title: 'Theme' })
    expect(rows(screens.themeMenu).find(([, selected]) => selected)).toEqual(['Dark mode', true])
    expect(rows(screens.themeMenu).at(-1)).toEqual(['New custom theme…', false])
    expect(readTuiScreen(screens.hooksMenu)).toMatchObject({ kind: 'tuiMenu', title: 'Hooks' })
    expect(readTuiScreen(screens.rewindMenu)).toMatchObject({
      kind: 'tuiMenu',
      title: 'Rewind',
      body: ['Nothing to rewind to yet.'],
      rows: []
    })
    expect(readTuiScreen(screens.effortMenu)).toMatchObject({ kind: 'tuiMenu', title: 'Effort' })
  })

  it('leaves the prompt, a running turn and a tool permission prompt alone', () => {
    expect(readTuiScreen(screens.idle)).toBeNull()
    expect(readTuiScreen(older.idle)).toBeNull()
    const working = [
      '✻ Working… (3s · esc to interrupt)',
      '─'.repeat(60),
      '❯ ',
      '─'.repeat(60),
      '  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt'
    ].join('\r\n')
    expect(readTuiScreen(working)).toBeNull()
    const permission = [
      '─'.repeat(60),
      ' Bash command',
      '   ls -la',
      ' Do you want to proceed?',
      ' ❯ 1. Yes',
      '   2. No',
      '',
      ' Esc to cancel'
    ].join('\r\n')
    expect(readTuiScreen(permission)).toBeNull()
  })

  it('keeps the readers it had: /resume, /mcp, /login and the first-run dialogs', () => {
    expect(readTuiScreen(older.resumeList)?.kind).toBe('resume')
    expect(readTuiScreen(older.mcpServers)?.kind).toBe('mcpServers')
    expect(readTuiScreen(older.loginMethods)?.kind).toBe('login')
    expect(readTuiScreen(older.trustDialog)?.kind).toBe('trustDialog')
    expect(readTuiScreen(older.bypassDialog)?.kind).toBe('bypassDialog')
  })
})

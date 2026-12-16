import { describe, expect, it } from 'vitest'
import overlays from './__fixtures__/claude-2.1.345-overlays.json'
import { readTuiScreen } from '../../../../shared/native-chat-tui-dialog'

// Why (ORCA-1687, S4): a signed-out pane answered every chat message with `Not logged in · Please
// run /login`, and /login opened a menu, a sign-in link and a code field the chat could not show.

describe('readTuiScreen: sign-in', () => {
  it('reads the signed-out state from the lines above the input box', () => {
    expect(readTuiScreen(overlays.signedOut)).toMatchObject({ kind: 'signedOut', rows: [] })
    expect(readTuiScreen(overlays.idle)).toBeNull()
  })

  it('does not read an old signed-out reply further up as the current state', () => {
    const screen = [
      '❯ hi',
      '  ⎿  Not logged in · Please run /login',
      '❯ /login',
      '  ⎿  Login successful',
      '❯ hi again',
      '● Hello!',
      '─'.repeat(60),
      '❯ ',
      '─'.repeat(60),
      '  ⏵⏵ auto mode on (shift+tab to cycle)'
    ].join('\r\n')
    expect(readTuiScreen(screen)).toBeNull()
  })

  it('reads the login methods with their detail', () => {
    const panel = readTuiScreen(overlays.loginMethods)
    expect(panel).toMatchObject({ kind: 'login', title: 'Login' })
    expect(panel?.body).toContain('Select login method:')
    expect(panel?.rows.map((row) => [row.label, row.detail, row.selected])).toEqual([
      ['Claude account with subscription', 'Individual, Team, or Enterprise', true],
      ['Anthropic Console account', 'API usage billing', false],
      ['3rd-party platform', 'Bedrock, Microsoft Foundry, Google Vertex AI', false]
    ])
    expect(readTuiScreen(overlays.loginConsole)?.rows.map((row) => row.label)).toEqual([
      'Sign in with your Console account (recommended)',
      'Create an API key (legacy)',
      'Go back'
    ])
  })

  it('reads the sign-in link and the code field', () => {
    const panel = readTuiScreen(overlays.loginUrl)
    expect(panel).toMatchObject({
      kind: 'login',
      url: `https://claude.ai/oauth/authorize?${'x'.repeat(46)}`,
      input: 'Paste code here if prompted',
      rows: []
    })
    expect(panel?.body.join(' ')).not.toContain('https://')
  })
})

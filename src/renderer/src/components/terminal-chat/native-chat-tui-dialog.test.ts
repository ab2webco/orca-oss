import { describe, expect, it } from 'vitest'
import overlays from './__fixtures__/claude-2.1.345-overlays.json'
import codexScreens from './__fixtures__/codex-0.177.4-hooks-review.json'
import { readTuiScreen } from '../../../../shared/native-chat-tui-dialog'

// Why (ORCA-1687, S3b): Claude asks these before the first prompt, and in the chat view the
// terminal that shows them is hidden, so the session waited on a question no one could see.
describe('readTuiScreen: first-run dialogs', () => {
  it('reads the folder trust dialog with its path, its text and both choices', () => {
    const panel = readTuiScreen(overlays.trustDialog)
    expect(panel).toMatchObject({ kind: 'trustDialog', title: 'Accessing workspace:' })
    expect(panel?.body[0]).toBe('/home/user/demo')
    expect(panel?.body.join(' ')).toContain('Is this a project you created or one you trust?')
    expect(panel?.rows.map((row) => [row.label, row.selected])).toEqual([
      ['No, exit', true],
      ['Yes, I trust this folder', false]
    ])
  })

  it('reads the .mcp.json server, external import and bypass dialogs', () => {
    expect(readTuiScreen(overlays.mcpjsonDialog)).toMatchObject({
      kind: 'mcpjsonDialog',
      title: 'New MCP server found in this project: demo-server'
    })
    expect(readTuiScreen(overlays.mcpjsonDialog)?.rows.map((row) => row.label)).toEqual([
      'Use this MCP server',
      'Use this and all future MCP servers in this project',
      'Continue without using this MCP server'
    ])
    const imports = readTuiScreen(overlays.importsDialog)
    expect(imports).toMatchObject({
      kind: 'importsDialog',
      title: 'Allow external CLAUDE.md file imports?'
    })
    expect(imports?.body).toContain('/home/user/extra.md')
    expect(imports?.rows.map((row) => row.label)).toEqual([
      'No, disable external imports',
      'Yes, allow external imports'
    ])
    const bypass = readTuiScreen(overlays.bypassDialog)
    expect(bypass).toMatchObject({ kind: 'bypassDialog' })
    expect(bypass?.rows.map((row) => row.label)).toEqual(['No, exit', 'Yes, I accept'])
  })

  it('leaves a tool permission prompt to its own card', () => {
    const screen = [
      '─'.repeat(60),
      ' Bash command',
      '',
      '   ls -la',
      '',
      ' Do you want to proceed?',
      ' ❯ 1. Yes',
      '   2. No',
      '',
      ' Esc to cancel'
    ].join('\r\n')
    expect(readTuiScreen(screen)).toBeNull()
  })
})

describe('readTuiScreen', () => {
  it('still reads the overlays and nothing from the plain prompt', () => {
    expect(readTuiScreen(overlays.mcpServers)?.kind).toBe('mcpServers')
    expect(readTuiScreen(overlays.idle)).toBeNull()
    expect(readTuiScreen(null)).toBeNull()
  })
})

// Why (ORCA-1734): Codex 0.177.4 asks this when its CODEX_HOME holds a hook no one trusted, and in
// the chat view the terminal that shows it is hidden, so a member sat on it unseen.
describe('readTuiScreen: Codex "Hooks need review"', () => {
  it('reads the dialog, its text and its three choices with the selected one', () => {
    const panel = readTuiScreen(codexScreens.hooksReview)
    expect(panel).toMatchObject({ kind: 'codexHooksDialog', title: 'Hooks need review' })
    expect(panel?.body).toEqual([
      '2 hooks are new or changed.',
      'Hooks can run outside the sandbox after you trust them.'
    ])
    expect(panel?.rows.map((row) => [row.label, row.selected])).toEqual([
      ['Review hooks', true],
      ['Trust all and continue', false],
      ["Continue without trusting (hooks won't run)", false]
    ])
  })

  it('reads nothing once the dialog is answered and the composer is back', () => {
    expect(readTuiScreen(codexScreens.afterContinue)).toBeNull()
  })
})

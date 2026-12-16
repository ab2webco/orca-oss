import { describe, expect, it } from 'vitest'
import overlays from './__fixtures__/claude-2.1.345-overlays.json'
import {
  ARROW_DOWN,
  ARROW_UP,
  readTuiPanelFromScreen,
  screenTextFromSerialized,
  tuiPanelSearchEdit,
  type ChatTuiPanel
} from '../../../../shared/native-chat-tui-panel'
import { moveTuiPanelSelection } from '../../../../shared/native-chat-tui-panel-keys'

// The fixtures are Claude Code 2.1.345's overlays at 100x40, as xterm's serialize addon returns
// them (the same call the chat's screen reader makes), with account paths and names replaced.

describe('screenTextFromSerialized', () => {
  // Why (ORCA-1687, S2): the serializer writes a run of blank cells as a cursor-forward, and
  // stripping it as an escape glued words together (`uvxtracker-mcp@latest`).
  it('turns cursor-forward runs back into spaces', () => {
    expect(screenTextFromSerialized('a\u001b[1Cb\u001b[3Cc')).toBe('a b   c')
    expect(screenTextFromSerialized('\u001b[2C\u001b[1mCommand:\u001b[0m   \u001b[7Cuvx')).toBe(
      '  Command:          uvx'
    )
  })
})

describe('readTuiPanelFromScreen', () => {
  it('reads no panel from the plain prompt', () => {
    expect(readTuiPanelFromScreen(overlays.idle)).toBeNull()
    expect(readTuiPanelFromScreen(null)).toBeNull()
  })

  it('reads no panel from an overlay it does not know', () => {
    const screen = `${'▔'.repeat(40)}\r\n  Select model\r\n  ❯ 1. Default\r\n  esc to close`
    expect(readTuiPanelFromScreen(screen)).toBeNull()
  })

  it('reads the /resume list: sessions with their age line, the project heading and the empty search', () => {
    const panel = readTuiPanelFromScreen(overlays.resumeList)
    expect(panel).toMatchObject({
      kind: 'resume',
      title: 'Resume session',
      search: '',
      back: false,
      empty: null
    })
    expect(panel?.rows.map((row) => [row.label, row.detail, row.heading, row.selected])).toEqual([
      [
        'README.md one-line addition',
        expect.stringMatching(/minutes ago · HEAD · 355\.9KB$/),
        'demo',
        true
      ],
      [
        'README.md one-line addition',
        expect.stringMatching(/minutes ago · HEAD · 353KB$/),
        'demo',
        false
      ],
      [
        'README.md one-line addition',
        expect.stringMatching(/minutes ago · HEAD · 355\.7KB$/),
        'demo',
        false
      ]
    ])
    // Same titles, so each row needs its own key to be reached.
    expect(new Set(panel?.rows.map((row) => row.key)).size).toBe(3)
  })

  it('reads the search text and the no-match line of /resume', () => {
    expect(readTuiPanelFromScreen(overlays.resumeSearch)).toMatchObject({
      kind: 'resume',
      search: 'R',
      back: false
    })
    expect(readTuiPanelFromScreen(overlays.resumeSearchEmpty)).toMatchObject({
      search: '',
      back: true
    })
    const noMatch = readTuiPanelFromScreen(overlays.resumeNoMatch)
    expect(noMatch).toMatchObject({
      kind: 'resume',
      search: 'mcp',
      empty: 'No sessions match "mcp".'
    })
    expect(noMatch?.rows).toEqual([])
  })

  it('reads the /mcp server list with status, tool count and section', () => {
    const panel = readTuiPanelFromScreen(overlays.mcpServers)
    expect(panel).toMatchObject({ kind: 'mcpServers', title: 'MCP servers', subtitle: '4 servers' })
    expect(
      panel?.rows.map((row) => [row.label, row.status, row.detail, row.heading, row.selected])
    ).toEqual([
      ['tracker', 'connected', '40 tools', 'User MCPs', true],
      ['easel', 'connected', '1 tool', 'Plugin MCPs', false],
      ['claude-artifacts', 'connected', '42 tools', 'Other MCPs', false],
      ['computer-use', 'disabled', null, 'Other MCPs', false]
    ])
  })

  it('reads one server: its fields, a wrapped path joined, and its actions', () => {
    const panel = readTuiPanelFromScreen(overlays.mcpServer)
    expect(panel).toMatchObject({
      kind: 'mcpServer',
      title: 'tracker',
      subtitle: 'MCP server',
      back: true
    })
    expect(panel?.fields).toEqual([
      { label: 'Status', value: '✔ connected' },
      { label: 'Command', value: 'uvx tracker-mcp@latest' },
      { label: 'Protocol', value: '2026-07-28' },
      {
        label: 'Config location',
        value: `/home/user/.config/claude/${'a'.repeat(52)}accounts/.claude.json`
      },
      { label: 'Capabilities', value: '40 tools' }
    ])
    expect(panel?.rows.map((row) => [row.label, row.selected])).toEqual([
      ['View tools', true],
      ['Reconnect', false],
      ['Disable in this project', false],
      ['Back', false]
    ])
  })

  // Why: a 70-column pane wrapped `Application Support` at its space, and joining the halves
  // without one broke the path.
  it('joins a value wrapped at a space with that space', () => {
    const screen = [
      '\u2594'.repeat(70),
      '  tracker',
      '  MCP server',
      '  Config location:  /home/user/Library/Application',
      '                    Support/demo/.claude.json',
      '  ❯ View tools',
      '  ↑/↓ to navigate · enter to select · esc to go back'
    ].join('\r\n')
    expect(readTuiPanelFromScreen(screen)?.fields).toEqual([
      {
        label: 'Config location',
        value: '/home/user/Library/Application Support/demo/.claude.json'
      }
    ])
  })

  it('reads a server tool list with the rows hidden below it', () => {
    const panel = readTuiPanelFromScreen(overlays.mcpTools)
    expect(panel).toMatchObject({
      kind: 'mcpTools',
      title: 'Tools for tracker',
      subtitle: '40 tools',
      moreAbove: 0,
      moreBelow: 9
    })
    expect(panel?.rows).toHaveLength(31)
    expect(panel?.rows[0]).toMatchObject({ label: 'check_connectivity', selected: true })
    const moved = readTuiPanelFromScreen(overlays.mcpToolsMoved)
    expect(moved?.rows.findIndex((row) => row.selected)).toBe(1)
  })

  it('reads one tool as text', () => {
    const panel = readTuiPanelFromScreen(overlays.mcpTool)
    expect(panel).toMatchObject({
      kind: 'mcpTool',
      title: 'create_test_cases',
      subtitle: 'tracker'
    })
    expect(panel?.rows).toEqual([])
    expect(panel?.fields).toEqual([
      { label: 'Full name', value: 'mcp__tracker__create_test_cases' }
    ])
    expect(panel?.body.join('\n')).toContain(
      'Create multiple test cases in Tracker from a BDD list.'
    )
    expect(panel?.body.join('\n')).not.toContain('\u001b')
  })
})

describe('tuiPanelSearchEdit', () => {
  it('types what was added and backspaces what was removed', () => {
    expect(tuiPanelSearchEdit('', 'rea')).toBe('rea')
    expect(tuiPanelSearchEdit('rea', 'read')).toBe('d')
    expect(tuiPanelSearchEdit('read', 're')).toBe('\u007f\u007f')
    expect(tuiPanelSearchEdit('read', 'rex')).toBe('\u007f\u007fx')
    expect(tuiPanelSearchEdit('same', 'same')).toBe('')
  })
})

describe('moveTuiPanelSelection', () => {
  function listPanel(selected: number, labels = ['a', 'b', 'c', 'd']): ChatTuiPanel {
    return {
      kind: 'mcpTools',
      title: 'Tools for x',
      subtitle: null,
      search: null,
      rows: labels.map((label, index) => ({
        key: label,
        label,
        detail: null,
        status: null,
        heading: null,
        selected: index === selected
      })),
      fields: [],
      body: [],
      moreAbove: 0,
      moreBelow: 0,
      empty: null,
      back: true
    }
  }

  function driver(start: number, options: { stuckAt?: number } = {}) {
    let selected = start
    const presses: string[] = []
    return {
      presses,
      read: () => listPanel(selected),
      press: (key: string) => {
        presses.push(key)
        if (options.stuckAt === selected) {
          return
        }
        selected += key === ARROW_DOWN ? 1 : -1
      },
      settle: async () => {}
    }
  }

  it('presses down, then up, one row at a time until the target row is selected', async () => {
    const down = driver(0)
    await expect(moveTuiPanelSelection({ targetKey: 'c', ...down })).resolves.toBe('done')
    expect(down.presses).toEqual([ARROW_DOWN, ARROW_DOWN])
    const up = driver(3)
    await expect(moveTuiPanelSelection({ targetKey: 'b', ...up })).resolves.toBe('done')
    expect(up.presses).toEqual([ARROW_UP, ARROW_UP])
  })

  it('stops when a press does not move the selection (a row the list skips)', async () => {
    const stuck = driver(1, { stuckAt: 1 })
    await expect(moveTuiPanelSelection({ targetKey: 'd', ...stuck })).resolves.toBe('unreachable')
    expect(stuck.presses).toEqual([ARROW_DOWN])
  })

  it('reports a row that is gone and a panel that closed', async () => {
    await expect(moveTuiPanelSelection({ targetKey: 'zz', ...driver(0) })).resolves.toBe(
      'unreachable'
    )
    await expect(
      moveTuiPanelSelection({
        targetKey: 'a',
        read: () => null,
        press: () => {},
        settle: async () => {}
      })
    ).resolves.toBe('closed')
  })
})

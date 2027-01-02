import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_HANDLERS } from './orchestrator-game'
import type { RuntimeClient } from '../runtime-client'

// ORCA-1110: a Claude pane started without the game mod has no Advisor row and no /orca-game commands.
describe('orca game lead from a pane without the game mod', () => {
  const saved = { ...process.env }
  let output: string[] = []
  let calls: [string, unknown][] = []

  /** `report` is what the host says of this pane's Claude account, or the error an older host throws. */
  const host = (
    config: Record<string, unknown> = { mode: 'on' },
    report: Record<string, unknown> | Error = { ownership: { state: 'none' } }
  ) =>
    ({
      call: async (method: string, params: unknown) => {
        calls.push([method, params])
        if (method === 'accounts.terminalClaudeAccount') {
          if (report instanceof Error) {
            throw report
          }
          return { ok: true, result: { terminal: 'h1', ptyId: 'p1', ...report } }
        }
        return method === 'game.leadRegister'
          ? { ok: true, result: { registered: true } }
          : {
              ok: true,
              result: {
                config,
                agents: [],
                worktree: {
                  id: 'wt1',
                  path: '/Users/me/cineco',
                  branch: 'main',
                  displayName: 'main'
                },
                lead: { autostart: false, cap: 3, agent: 'claude' },
                role: 'lead'
              }
            }
      }
    }) as unknown as RuntimeClient

  // Why: the Inherited section's record reads are checked in orchestrator-game-inherited.test.ts.
  const registerCalls = () =>
    calls
      .map(([method]) => method)
      .filter((method) => method !== 'game.ownerQuestions' && method !== 'game.decisions')

  const lead = (client: RuntimeClient, json = false) =>
    ORCHESTRATOR_GAME_HANDLERS['game lead']({ flags: new Map(), client, cwd: '/tmp', json })

  beforeEach(() => {
    output = []
    calls = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    // Why: the suite itself may run inside a Claude, WSL, SSH or game pane, which export these.
    for (const name of [
      'CLAUDECODE',
      'ORCA_GAME_MODE',
      'ORCA_GAME_CLI',
      'ORCA_GAME_ROLE',
      'ORCA_CLI_COMMAND',
      'ORCA_RELAY_SOCKET_PATH',
      'ORCA_REMOTE_CLI_BIN_DIR',
      'ORCA_PANE_KEY',
      'ORCA_AGENT_LAUNCH_TOKEN',
      'AI_AGENT'
    ]) {
      delete process.env[name]
    }
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
    process.env.CLAUDECODE = '1'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
  })

  it('refuses a local plain Claude pane and says how to start a full lead', async () => {
    await lead(host())

    const text = output.join('\n')
    expect(calls.map(([method]) => method)).toEqual([
      'game.state',
      'terminal.show',
      'accounts.terminalClaudeAccount'
    ])
    expect(text).toMatch(/^Not the lead: this Claude pane was started without Orca's game mod/)
    expect(text).toContain('no Advisor row')
    expect(text).toContain('Claude Agent Teams')
    expect(text).toContain('/orca-game:lead')
    expect(text).not.toContain('You are the lead of')
  })

  // ORCA-1837: the refusal told the person to open the tab by hand, on whatever account it got.
  const shared = { state: 'account', accountId: 'acct-lead', email: null, pinned: false }

  it("offers to open the Agent Teams tab on this pane's pinned account", async () => {
    process.env.ORCA_GAME_CLI = 'orca-dev'
    await lead(
      host(
        { mode: 'on' },
        { ownership: { ...shared, pinned: true }, newTabAccountId: 'acct-default' }
      )
    )

    expect(calls).toContainEqual(['accounts.terminalClaudeAccount', { terminal: 'h1' }])
    const text = output.join('\n')
    expect(text).toContain(
      "Offer to open it for the person: on a yes, run `orca-dev terminal create --worktree 'id:wt1' --agent claude-agent-teams --claude-account acct-lead --focus`, which opens it on this pane's Claude account, and ask them to run /orca-game:lead there. Keep working"
    )
  })

  it('names no account for a shared pane whose account a new tab here gets anyway', async () => {
    await lead(host({ mode: 'on' }, { ownership: shared, newTabAccountId: 'acct-lead' }))

    const text = output.join('\n')
    expect(text).toContain(
      "run `orca terminal create --worktree 'id:wt1' --agent claude-agent-teams --focus`, which opens it in this workspace, and ask them to run /orca-game:lead there. Keep working"
    )
  })

  it('names a shared pane account when a new tab here gets another, with the command to run if Orca refuses it', async () => {
    await lead(host({ mode: 'on' }, { ownership: shared, newTabAccountId: 'acct-default' }))

    expect(output.join('\n')).toContain(
      "run `orca terminal create --worktree 'id:wt1' --agent claude-agent-teams --claude-account acct-lead --focus`, which opens it on this pane's Claude account, and ask them to run /orca-game:lead there. If Orca refuses that account because this pane holds its login, run `orca terminal create --worktree 'id:wt1' --agent claude-agent-teams --focus` instead and tell the person the new tab runs on the account a new tab gets here, not this pane's. Keep working"
    )

    output = []
    await lead(host({ mode: 'on' }, { ownership: shared, newTabAccountId: 'acct-default' }), true)

    expect(JSON.parse(output.join(''))).toMatchObject({
      result: {
        outcome: 'plain',
        openTab:
          "orca terminal create --worktree 'id:wt1' --agent claude-agent-teams --claude-account acct-lead --focus",
        openTabFallback:
          "orca terminal create --worktree 'id:wt1' --agent claude-agent-teams --focus"
      }
    })
  })

  it.each([
    ['a space', '/Users/me/My Projects/app', "'id:/Users/me/My Projects/app'"],
    ['a Windows path', 'C:\\Users\\me\\app', "'id:C:\\Users\\me\\app'"],
    ['a single quote', "/Users/me/o'brien", "'id:/Users/me/o'\\''brien'"]
  ])('quotes a workspace whose path has %s as one shell argument', async (_name, id, quoted) => {
    process.env.ORCA_WORKTREE_ID = id
    await lead(host(), true)

    expect(JSON.parse(output.join('')).result.openTab).toBe(
      `orca terminal create --worktree ${quoted} --agent claude-agent-teams --focus`
    )
  })

  it('names no account for a shared pane on a host that cannot say what a new tab gets', async () => {
    await lead(host({ mode: 'on' }, { ownership: shared }))

    expect(output.join('\n')).toContain(
      "run `orca terminal create --worktree 'id:wt1' --agent claude-agent-teams --focus`, which opens it in this workspace,"
    )
  })

  it('still offers the tab, with no account, on a host that cannot say which account the pane has', async () => {
    await lead(host({ mode: 'on' }, new Error('method_not_found')))

    expect(output.join('\n')).toContain(
      "run `orca terminal create --worktree 'id:wt1' --agent claude-agent-teams --focus`, which opens it in this workspace,"
    )

    output = []
    await lead(host({ mode: 'on' }, new Error('method_not_found')), true)

    expect(JSON.parse(output.join(''))).toMatchObject({
      result: {
        outcome: 'plain',
        openTab: "orca terminal create --worktree 'id:wt1' --agent claude-agent-teams --focus"
      }
    })
  })

  it('names the refusal in JSON with no brief', async () => {
    await lead(host(), true)

    expect(JSON.parse(output.join(''))).toMatchObject({
      result: { role: 'lead', brief: null, outcome: 'plain' }
    })
  })

  it('leads as before in a pane launched with the game mod', async () => {
    process.env.ORCA_GAME_MODE = 'on'
    process.env.ORCA_GAME_CLI = '/opt/Orca/bin/orca'

    await lead(host())

    const text = output.join('\n')
    expect(registerCalls()).toEqual(['game.state', 'game.leadRegister'])
    expect(text).toMatch(/^# You are the lead of cineco/)
    expect(text).toContain('`/opt/Orca/bin/orca game launch <ticket>`')
  })

  it('leads over SSH, where the mod never loads, and says what that pane lacks', async () => {
    process.env.ORCA_RELAY_SOCKET_PATH = '/tmp/orca-relay.sock'

    await lead(host())

    const text = output.join('\n')
    expect(registerCalls()).toEqual(['game.state', 'game.leadRegister'])
    expect(text).toMatch(/^This pane leads without Orca's game mod, which never loads over SSH/)
    expect(text).toContain('You are the lead of cineco')
  })

  it('leads in WSL with the CLI Orca named there, never a bare orca', async () => {
    process.env.ORCA_CLI_COMMAND = 'orca-ide'

    await lead(host())

    const text = output.join('\n')
    expect(text).toMatch(/^This pane leads without Orca's game mod, which never loads in WSL/)
    expect(text).toContain('`orca-ide game launch <ticket>`')
    expect(text).not.toContain('`orca game launch')
  })

  it('leads with the game off for the project and says so', async () => {
    await lead(host({ mode: 'off' }))
    await lead(host({ mode: 'on', show: false }))

    const text = output.join('\n')
    expect(calls.filter(([method]) => method === 'game.leadRegister')).toHaveLength(2)
    expect(text.match(/the game is off for this project/g)).toHaveLength(2)
  })

  it('leads on a Claude Code too old for the mod, instead of sending it to a tab just as plain', async () => {
    process.env.AI_AGENT = 'claude-code_2-1-200_agent'

    await lead(host())

    const text = output.join('\n')
    expect(registerCalls()).toEqual(['game.state', 'game.leadRegister'])
    expect(text).toMatch(
      /^This pane leads without Orca's game mod, because it needs Claude Code 2\.1\.287/
    )
    expect(text).toContain('You are the lead of cineco')
  })

  it('refuses a plain pane on a Claude Code new enough for the mod', async () => {
    process.env.AI_AGENT = 'claude-code_2-1-319_agent'

    await lead(host())

    expect(calls.map(([method]) => method)).toEqual([
      'game.state',
      'terminal.show',
      'accounts.terminalClaudeAccount'
    ])
    expect(output.join('\n')).toMatch(/^Not the lead: this Claude pane/)
  })

  it('leaves a lead that is not Claude as it was', async () => {
    delete process.env.CLAUDECODE

    await lead(host())

    const text = output.join('\n')
    expect(registerCalls()).toEqual(['game.state', 'game.leadRegister'])
    expect(text).toMatch(/^# You are the lead of cineco/)
  })
})

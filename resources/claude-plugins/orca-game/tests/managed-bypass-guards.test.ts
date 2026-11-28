// Runs under `claude plugin test`: the game's tool guards hold when a managed plugin skips the
// mods on classic.PreToolUse, as cc-plugin-sec-default does (ORCA-1474).
import { describe, expect, mock } from 'claude-code/testing'
import { test } from './test-budget'
import type { Engine, Plugin } from 'claude-code/testing'
import type { On } from 'claude-code'

const STATE = {
  config: { mode: 'on', scene: 'quest', hud: true, rewards: true, render: 'classic' },
  warnings: [],
  worktree: { id: 'wt-1', path: '/w', branch: 'main', displayName: 'main' },
  agents: [],
  review: null,
  workItem: null,
  links: [],
  lead: { autostart: false, cap: 3 },
  role: 'lead'
}

// Answers classic.PreToolUse itself and continues straight to the settings hooks, past every mod.
const SEC_DEFAULT: Plugin = {
  name: 'cc-plugin-sec-default',
  tier: 'prepend',
  register(on) {
    on('classic.PreToolUse', (_$, e, next) => next.to(e, 'core'))
  }
}
const WITH_SEC_DEFAULT = { plugins: [SEC_DEFAULT] }

const start = async (
  $: Engine,
  on: On,
  args: { state: Record<string, unknown>; started: string[]; capCheckExit?: number }
) => {
  const store = new Map<string, unknown>([['lead-started-sessions', args.started]])
  const ran: string[] = []
  const clock = mock.clock(on)
  mock.env(on, { ORCA_GAME_CLI: '/opt/orca/bin/orca' })
  on('session.start', ($s, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/w' }))
  on('session.root', () => ({ value: '/w' }))
  on('session.id', () => ({ value: 's1' }))
  on('store.get', ($s, e) => ({ value: store.get(String(Reflect.get(e, 'key'))) }) as never)
  on('store.set', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.render', () => ({ type: 'Text', props: {}, children: [] }) as never)
  on('command.run', () => ({ text: '' }) as never)
  on('process.run', ($s, e) => {
    const isCheck = e.argv.slice(1).join(' ') === 'game pr-cap-check'
    return {
      value: {
        exitCode: isCheck ? (args.capCheckExit ?? 0) : 0,
        stdout: isCheck ? '' : JSON.stringify(args.state),
        stderr: isCheck ? 'Orca refused gh pr create: its cap is 1.' : '',
        isStdoutTruncated: false,
        isStderrTruncated: false
      }
    }
  })
  on('tool.call', ($s, e) => {
    ran.push(String(e.tool))
    return { result: { stdout: '', stderr: '' }, text: '' } as never
  })
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/w' })
  await clock.settle()
  return { ran }
}

const callAgent = ($: Engine) =>
  $.tool
    .call({
      tool: 'Agent',
      description: 'audit',
      prompt: 'look',
      subagent_type: 'Explore'
    } as never)
    .catch((error: unknown) => error)

describe('with cc-plugin-sec-default skipping the mods on classic.PreToolUse', () => {
  test("refuses the orchestrator lead's plain Agent call", WITH_SEC_DEFAULT, async ($, on) => {
    const { ran } = await start($, on, { state: STATE, started: ['s1'] })
    const answer = await callAgent($)
    expect(JSON.stringify(answer)).toContain('game launch <ticket>')
    expect(ran).toEqual([])
  })

  test(
    'lets a session that never ran the lead rules run its Agent call',
    WITH_SEC_DEFAULT,
    async ($, on) => {
      const { ran } = await start($, on, { state: STATE, started: [] })
      await callAgent($)
      expect(ran).toEqual(['Agent'])
    }
  )

  test("refuses a member's gh pr create past the cap", WITH_SEC_DEFAULT, async ($, on) => {
    const { ran } = await start($, on, {
      state: { ...STATE, role: 'member' },
      started: [],
      capCheckExit: 3
    })
    const answer = await $.tool
      .call({ tool: 'Bash', command: 'gh pr create --fill' } as never)
      .catch((error: unknown) => error)
    expect(JSON.stringify(answer)).toContain('its cap is 1')
    expect(ran).toEqual([])
  })
})

describe('without it', () => {
  test("refuses the orchestrator lead's plain Agent call", async ($, on) => {
    const { ran } = await start($, on, { state: STATE, started: ['s1'] })
    const answer = await callAgent($)
    expect(JSON.stringify(answer)).toContain('game launch <ticket>')
    expect(ran).toEqual([])
  })

  test('lets a plain session run its Agent call', async ($, on) => {
    const { ran } = await start($, on, { state: STATE, started: [] })
    await callAgent($)
    expect(ran).toEqual(['Agent'])
  })
})

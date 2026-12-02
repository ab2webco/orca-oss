import { describe, expect, it } from 'vitest'
import { formatGameLaunch, type GameLaunchResult } from './orchestrator-game-launch-result'

const launched: GameLaunchResult = {
  ticket: 'ORCA-7',
  name: 'Kael',
  agent: 'claude',
  runId: 'run_1',
  taskId: 'task_1',
  dispatchId: 'ctx_1',
  state: 'ready'
}

describe('formatGameLaunch nesting warning (ORCA-1116)', () => {
  it('says why a member is not under the lead', () => {
    const text = formatGameLaunch({
      ...launched,
      effects: [
        { action: 'reused' },
        {
          action: 'lineage_unresolved',
          warning:
            "Not nested under the lead's worktree: Worktree instance identity was unavailable."
        }
      ]
    })

    expect(text).toBe(
      'ORCA-7 (Kael): member ctx_1 [ready] claude\n' +
        "Warning: Not nested under the lead's worktree: Worktree instance identity was unavailable."
    )
  })

  it('adds nothing when the member nested', () => {
    expect(formatGameLaunch({ ...launched, effects: [{ action: 'created_child' }] })).toBe(
      'ORCA-7 (Kael): member ctx_1 [ready] claude'
    )
  })
})

describe('formatGameLaunch missing hook scripts (ORCA-1543)', () => {
  const missing = (script: string) => ({
    kind: 'agent_config',
    action: 'hook_script_missing',
    warning: `Claude PreToolUse hook script ${script} is missing.`
  })

  it('names each missing script once, on the paired host the member runs on', () => {
    const text = formatGameLaunch({
      ...launched,
      server: { name: 'koombea' },
      effects: [{ action: 'reused' }, missing('/w/.claude/hooks/a.sh'), missing('/h/b.py')]
    })

    expect(text).toBe(
      'ORCA-7 (Kael): member ctx_1 [ready] claude\n' +
        'Warning on koombea: Claude PreToolUse hook script /w/.claude/hooks/a.sh is missing.\n' +
        'Warning on koombea: Claude PreToolUse hook script /h/b.py is missing.'
    )
  })

  it('says no host for a member on this one', () => {
    expect(formatGameLaunch({ ...launched, effects: [missing('/w/a.sh')] })).toBe(
      'ORCA-7 (Kael): member ctx_1 [ready] claude\n' +
        'Warning: Claude PreToolUse hook script /w/a.sh is missing.'
    )
  })
})

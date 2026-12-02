import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { liveClaudePtyIds } from '../../../claude-accounts/live-pty-account-state'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import { ORCHESTRATION_METHODS } from './orchestration'

// ORCA-1543: a missing hook script is named once at member start instead of on every Bash call.
describe("workerStart reports hook scripts missing from a member's Claude settings", () => {
  const coordinatorPaneKey = 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService
  let runId: string
  let project: string

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'orca-1543-local-'))
    mkdirSync(join(project, '.claude'))
    writeFileSync(
      join(project, '.claude', 'settings.local.json'),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            {
              matcher: 'Bash',
              hooks: [
                { command: '$CLAUDE_PROJECT_DIR/.claude/hooks/pre-release-upstream-check.sh' }
              ]
            }
          ]
        }
      })
    )
    // Why an empty folder: the shared home's own settings stay out of this test.
    vi.stubEnv('CLAUDE_CONFIG_DIR', join(project, 'empty-home'))
    liveClaudePtyIds.add('pty_local_member')
    db = new OrchestrationDb(':memory:')
    runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    runId = db.createRun({
      objective: 'Test member hook check',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey
    }).id
    vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_coord'
        ? coordinatorPaneKey
        : handle === 'term_worker'
          ? 'tab_worker:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
          : null
    )
    vi.spyOn(runtime, 'getTerminalProcessIncarnation').mockImplementation((handle) =>
      handle === 'term_worker' ? 'runtime_test:term_worker:1' : null
    )
    vi.spyOn(runtime, 'validateOrchestrationAgentLauncher').mockImplementation(() => {})
    vi.spyOn(runtime, 'showTerminal').mockResolvedValue({
      handle: 'term_coord',
      worktreeId: 'repo::lead',
      status: 'running'
    } as never)
    vi.spyOn(runtime, 'showManagedWorktree').mockResolvedValue({
      id: 'repo::lead',
      repoId: 'repo'
    } as never)
    vi.spyOn(runtime, 'showRepo').mockResolvedValue({ id: 'repo', kind: 'git' } as never)
    vi.spyOn(runtime, 'showManagedTerminalWorkspace').mockResolvedValue({
      id: 'repo::member',
      repoId: 'repo'
    } as never)
    vi.spyOn(runtime, 'createTerminal').mockResolvedValue({
      handle: 'term_worker',
      surface: 'background'
    } as never)
    vi.spyOn(runtime, 'createManagedWorktree').mockResolvedValue({
      worktree: { id: 'repo::created', repoId: 'repo' },
      startupTerminal: { spawned: true, handle: 'term_worker' },
      setupReceipt: { requested: 'run', hookFound: false, state: 'not_configured' }
    } as never)
    vi.spyOn(runtime, 'listTerminals').mockResolvedValue({
      terminals: [{ handle: 'term_worker', title: 'Claude' }],
      totalCount: 1,
      truncated: false
    } as never)
    vi.spyOn(runtime, 'waitForTerminal').mockResolvedValue({
      handle: 'term_worker',
      condition: 'tui-idle',
      satisfied: true,
      status: 'running',
      exitCode: null
    })
    vi.spyOn(runtime, 'snapshotClaudeTerminalSwitchTarget').mockImplementation(
      async () =>
        ({
          ok: true,
          ptyId: 'pty_local_member',
          cwd: project,
          isWsl: false,
          remoteConnectionId: null
        }) as never
    )
    vi.spyOn(runtime, 'nestGameMemberWorktree').mockResolvedValue(null)
    vi.spyOn(runtime, 'getTerminalOrchestrationCliCommand').mockReturnValue('orca')
    vi.spyOn(runtime, 'gameMemberBriefTargetFor').mockResolvedValue(null as never)
    vi.spyOn(runtime, 'sendTerminalAgentPrompt').mockResolvedValue({
      handle: 'term_worker',
      accepted: true,
      bytesWritten: 1
    })
    vi.spyOn(runtime, 'waitForAgentComposerReady').mockResolvedValue({
      ready: true,
      proven: true,
      state: 'ready',
      signal: 'codex-composer-prompt',
      waitedMs: 1
    })
  })

  afterEach(() => {
    db.close()
    liveClaudePtyIds.delete('pty_local_member')
    rmSync(project, { recursive: true, force: true })
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  async function startWorker(overrides: Record<string, unknown>) {
    const task = db.createTask({ spec: 'game member task', runId })
    const method = ORCHESTRATION_METHODS.find(
      (candidate) => candidate.name === 'orchestration.workerStart'
    )!
    const params = method.params!.parse({
      task: task.id,
      from: 'term_coord',
      agent: 'claude',
      worktree: 'id:repo::member',
      ...overrides
    })
    return (await method.handler(params, { runtime })) as { state: string; effects: unknown[] }
  }

  const missingHook = () => ({
    kind: 'agent_config',
    action: 'hook_script_missing',
    id: 'term_worker',
    warning: `Claude PreToolUse hook script ${project}/.claude/hooks/pre-release-upstream-check.sh is missing, so the hook fails on every matching call and its check never runs. It is named in ${join(project, '.claude', 'settings.local.json')}: remove it there or restore the script.`
  })

  it('names the missing script once in the start receipt', async () => {
    const result = await startWorker({ game: true })

    expect(result.state).toBe('ready')
    expect(result.effects.filter((one) => JSON.stringify(one).includes('hook_script'))).toEqual([
      missingHook()
    ])
  })

  it('checks nothing for a plain worker or a Codex member', async () => {
    for (const overrides of [{}, { game: true, agent: 'codex' }]) {
      const result = await startWorker(overrides)

      expect(JSON.stringify(result.effects)).not.toContain('hook_script_missing')
    }
  })
})

import { describe, expect, it, vi } from 'vitest'
import type { SleepingAgentSessionRecord } from '../../../shared/agent-session-resume'
import {
  buildAiVaultResumeCopyCommandForWorktree,
  buildAiVaultResumeStartupForWorktree
} from './ai-vault-resume-command'

vi.mock('@/lib/new-workspace', () => ({
  CLIENT_PLATFORM: 'darwin'
}))

const SESSION_ID = '11111111-2222-4333-8444-555555555555'
const TEAMS_COMMAND = 'orca claude-teams --dangerously-skip-permissions'
const LOCAL_WORKTREE = 'repo-1::worktree-1'
const SSH_WORKTREE = 'repo-1::worktree-ssh'

type State = Parameters<typeof buildAiVaultResumeStartupForWorktree>[0]['state']

function record(overrides: Partial<SleepingAgentSessionRecord> = {}): SleepingAgentSessionRecord {
  return {
    paneKey: 'tab-1:leaf-1',
    worktreeId: LOCAL_WORKTREE,
    agent: 'claude',
    providerSession: { key: 'session_id', id: SESSION_ID },
    prompt: 'lead the team',
    state: 'working',
    capturedAt: 10,
    updatedAt: 10,
    origin: 'live',
    launchConfig: { agentCommand: TEAMS_COMMAND, agentArgs: '', agentEnv: {} },
    ...overrides
  }
}

function makeState(records: SleepingAgentSessionRecord[] = []): State {
  return {
    activeRepoId: 'repo-1',
    activeWorktreeId: LOCAL_WORKTREE,
    folderWorkspaces: [],
    projectGroups: [],
    repos: [{ id: 'repo-1', path: '/Users/ada/repo' }],
    projects: [{ id: 'repo-1', sourceRepoIds: ['repo-1'] }],
    settings: {
      agentDefaultArgs: { claude: '', codex: '' },
      agentDefaultEnv: { claude: {}, codex: {} }
    },
    worktreesByRepo: {
      'repo-1': [
        { id: LOCAL_WORKTREE, repoId: 'repo-1', path: '/Users/ada/repo' },
        { id: SSH_WORKTREE, repoId: 'repo-1', path: '/home/ada/repo', hostId: 'ssh:conn-1' }
      ]
    },
    sleepingAgentSessionsByPaneKey: Object.fromEntries(records.map((r) => [r.paneKey, r]))
  } as unknown as State
}

function resume(
  state: State,
  overrides: { commandOverride?: string; agent?: 'claude' | 'codex'; sessionId?: string } = {}
): string {
  return buildAiVaultResumeStartupForWorktree({
    state,
    worktreeId: LOCAL_WORKTREE,
    session: {
      agent: overrides.agent ?? 'claude',
      sessionId: overrides.sessionId ?? SESSION_ID,
      cwd: '/Users/ada/repo',
      codexHome: null
    },
    commandOverride: overrides.commandOverride
  }).command
}

const PLAIN = `claude '--resume' '${SESSION_ID}'`
const TEAMS = `${TEAMS_COMMAND} '--resume' '${SESSION_ID}'`

describe('AI Vault resume of a captured launch (ORCA-624)', () => {
  it('resumes through orca claude-teams when the session was captured launched through it', () => {
    const startup = buildAiVaultResumeStartupForWorktree({
      state: makeState([record()]),
      worktreeId: LOCAL_WORKTREE,
      session: { agent: 'claude', sessionId: SESSION_ID, cwd: '/Users/ada/repo', codexHome: null }
    })

    expect(startup.command).toBe(TEAMS)
    expect(startup.launchConfig?.agentCommand).toBe(TEAMS_COMMAND)
  })

  it('copies the same claude-teams command', () => {
    expect(
      buildAiVaultResumeCopyCommandForWorktree({
        state: makeState([record()]),
        worktreeId: LOCAL_WORKTREE,
        session: { agent: 'claude', sessionId: SESSION_ID, cwd: '/Users/ada/repo', codexHome: null }
      })
    ).toBe(`cd '/Users/ada/repo' && ${TEAMS}`)
  })

  it('keeps plain claude with no record, or a record without a captured command', () => {
    expect(resume(makeState())).toBe(PLAIN)
    expect(resume(makeState([record({ launchConfig: undefined })]))).toBe(PLAIN)
    expect(resume(makeState([record({ launchConfig: { agentArgs: '', agentEnv: {} } })]))).toBe(
      PLAIN
    )
  })

  it('lets the vault command override win over the captured command', () => {
    expect(resume(makeState([record()]), { commandOverride: 'my-claude' })).toBe(
      `my-claude '--resume' '${SESSION_ID}'`
    )
  })

  it('never applies a record of another provider session or another agent', () => {
    expect(resume(makeState([record()]), { sessionId: 'other-session' })).toBe(
      `claude '--resume' 'other-session'`
    )
    expect(resume(makeState([record({ agent: 'codex' })]))).toBe(PLAIN)
  })

  it('takes the newest record when two match the same session', () => {
    const older = record({
      paneKey: 'tab-0:leaf-0',
      updatedAt: 5,
      launchConfig: { agentCommand: 'old-claude', agentArgs: '', agentEnv: {} }
    })
    const newer = record({ updatedAt: 20 })

    expect(resume(makeState([newer, older]))).toBe(TEAMS)
    expect(resume(makeState([older, newer]))).toBe(TEAMS)
  })

  it('does not apply a record captured on another host to a local session', () => {
    expect(resume(makeState([record({ worktreeId: SSH_WORKTREE })]))).toBe(PLAIN)
  })

  it('resumes a session scanned on an SSH host through the record captured on that host', () => {
    const args: Parameters<typeof buildAiVaultResumeStartupForWorktree>[0] = {
      state: makeState([record({ worktreeId: SSH_WORKTREE })]),
      worktreeId: SSH_WORKTREE,
      session: {
        agent: 'claude',
        sessionId: SESSION_ID,
        cwd: '/home/ada/sub/dir',
        codexHome: null,
        executionHostId: 'ssh:conn-1',
        executionHostPlatform: 'linux',
        resumeCommand: `cd '/home/ada/sub/dir' && claude --resume ${SESSION_ID}`
      }
    }
    const startup = buildAiVaultResumeStartupForWorktree(args)

    expect(startup.command).toBe(TEAMS)
    // Why: the host's line carried its own `cd`; Claude finds a session only from its own cwd.
    expect(startup.cwd).toBe('/home/ada/sub/dir')
    expect(buildAiVaultResumeCopyCommandForWorktree(args)).toBe(
      `cd '/home/ada/sub/dir' && ${TEAMS}`
    )
  })
})

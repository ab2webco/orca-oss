// @vitest-environment happy-dom

import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AiVaultSession } from '../../../../shared/ai-vault-types'
import type { AppState } from '@/store/types'
import { useAppStore } from '@/store'
import { makeTab } from '@/store/slices/store-test-helpers'
import { useAiVaultSessionLaunchActions } from './ai-vault-session-launch-actions'
import type { AiVaultSessionResumeTargetState } from './ai-vault-session-resume'

const launchAiVaultSessionInNewTab = vi.fn((_args: { command: string }) => ({ tabId: 'tab-new' }))

vi.mock('@/lib/launch-ai-vault-session', () => ({
  launchAiVaultSessionInNewTab: (args: { command: string }) => launchAiVaultSessionInNewTab(args)
}))
vi.mock('@/lib/ai-vault-session-resume-preparation', () => ({
  prepareAiVaultSessionForResume: async (session: AiVaultSession) => ({
    session,
    claudeUniverse: null
  }),
  claudeResumeLaunchAccountFromUniverse: () => ({})
}))
vi.mock('./ai-vault-session-launch-target', () => ({
  resolveAiVaultSessionLaunchTargetOrNotify: (args: { targetWorktreeId?: string }) => ({
    worktreeId: args.targetWorktreeId
  })
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const SESSION_ID = '11111111-2222-4333-8444-555555555555'
const WORKTREE_ID = 'repo-1::worktree-1'
const TEAMS_COMMAND = 'orca claude-teams --dangerously-skip-permissions'

const session = {
  agent: 'claude',
  sessionId: SESSION_ID,
  cwd: '/Users/ada/repo',
  codexHome: null,
  filePath: `/Users/ada/.claude/projects/repo/${SESSION_ID}.jsonl`
} as AiVaultSession

const initialState = useAppStore.getState()

// The lead pane as `orca claude-teams` opens it, then Claude's hooks reporting it (ORCA-617).
function captureTeamsLead(): void {
  useAppStore.setState({
    activeRepoId: 'repo-1',
    activeWorktreeId: WORKTREE_ID,
    repos: [{ id: 'repo-1', path: '/Users/ada/repo' }],
    worktreesByRepo: {
      'repo-1': [{ id: WORKTREE_ID, repoId: 'repo-1', path: '/Users/ada/repo' }]
    },
    tabsByWorktree: { [WORKTREE_ID]: [makeTab({ id: 'tab-1', worktreeId: WORKTREE_ID })] }
  } as unknown as Partial<AppState>)
  const store = useAppStore.getState()
  store.registerAgentLaunchConfig(
    'tab-1:leaf-1',
    { agentCommand: TEAMS_COMMAND, agentArgs: '', agentEnv: {} },
    { agentType: 'claude-agent-teams', launchToken: 'launch-1', tabId: 'tab-1', leafId: 'leaf-1' }
  )
  store.setAgentStatus(
    'tab-1:leaf-1',
    { state: 'working', prompt: 'lead the team', agentType: 'claude' },
    'Claude',
    { updatedAt: 10, stateStartedAt: 10 },
    { tabId: 'tab-1', worktreeId: WORKTREE_ID },
    { providerSession: { key: 'session_id', id: SESSION_ID }, launchToken: 'launch-1' }
  )
}

function renderActions() {
  return renderHook(() =>
    useAiVaultSessionLaunchActions({
      activeWorktree: null,
      activeWorktreeId: WORKTREE_ID,
      targetState: {} as AiVaultSessionResumeTargetState
    })
  ).result.current
}

afterEach(() => {
  useAppStore.setState(initialState, true)
  launchAiVaultSessionInNewTab.mockClear()
})

describe('AI Vault Resume of an orca claude-teams lead (ORCA-624)', () => {
  it('queues the resume through orca claude-teams, so the game loads', async () => {
    captureTeamsLead()

    renderActions().handleResume(session, WORKTREE_ID)

    await waitFor(() => expect(launchAiVaultSessionInNewTab).toHaveBeenCalledTimes(1))
    const command = launchAiVaultSessionInNewTab.mock.calls[0]![0].command
    expect(command).toContain(`${TEAMS_COMMAND} `)
    expect(command).toContain(SESSION_ID)
    expect(command).toMatch(/--resume/)
  })

  it('copies the same claude-teams resume command', async () => {
    captureTeamsLead()
    const writeClipboardText = vi.fn(async (_text: string) => {})
    vi.stubGlobal('api', { ui: { writeClipboardText } })
    try {
      await renderActions().copyResumeCommand(session, WORKTREE_ID)
    } finally {
      vi.unstubAllGlobals()
    }

    expect(writeClipboardText).toHaveBeenCalledTimes(1)
    expect(writeClipboardText.mock.calls[0]![0]).toContain(`${TEAMS_COMMAND} `)
  })
})

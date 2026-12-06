import { describe, expect, it } from 'vitest'
import { setupTerminalCreateSurfacing } from './ipc-events-terminal-create-test-harness'

describe('useIpcEvents runtime terminal create account (ORCA-1592)', () => {
  it('queues a phone-created agent tab on the managed account the runtime chose', async () => {
    const { requestTerminalCreateListenerRef, queueTabStartupCommand } =
      await setupTerminalCreateSurfacing(() => false)
    const requestCreate = requestTerminalCreateListenerRef.current
    if (!requestCreate) {
      throw new Error('Expected the runtime terminal create listener to be registered')
    }

    requestCreate({
      requestId: 'req-account',
      worktreeId: 'wt-2',
      command: 'claude',
      launchAgent: 'claude-agent-teams',
      claudeAccountId: 'scloud',
      source: 'runtime-session',
      activate: false
    })

    expect(queueTabStartupCommand).toHaveBeenCalledWith('tab-new', {
      command: 'claude',
      launchAgent: 'claude-agent-teams',
      claudeAccountId: 'scloud'
    })
  })
})

import { renameSync } from 'node:fs'
import path from 'node:path'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { waitForRuntimeWorktree } from './helpers/game-cycle-contract'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'

async function runtimeListsWorktree(client: RuntimeClient, worktreeId: string): Promise<boolean> {
  const listed = await client.call<{ worktrees: { id: string }[] }>('worktree.list', {})
  return listed.result.worktrees.some((one) => one.id === worktreeId)
}

// ORCA-1133 / ORCA-1145: a local `git worktree list` that fails once is cached as zero rows for its
// 30 s backoff. A lead that starts a member in that window, as right after launch, must still get it.
test('workerStart with an id: worktree starts the member while a failed scan backs off', async ({
  electronApp,
  orcaPage
}) => {
  test.setTimeout(180_000)
  const agent = createStdinLoggingAgent()
  let hiddenGit: { from: string; to: string } | null = null
  try {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActivePanePtyId(orcaPage)
    const pane = await waitForActivePaneHookDescriptor(orcaPage)
    const worktreePath = await orcaPage.evaluate(
      (id) => window.__store!.getState().getKnownWorktreeById(id)!.path,
      worktreeId
    )
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' }
    })
    const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const client = new RuntimeClient(userDataDir, 30_000, null, null)
    const lead = (
      await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
        paneKey: pane.paneKey
      })
    ).result.terminal.handle
    // Why a foreground process: a lead pane back at its shell is not a live lead.
    await client.call('terminal.send', {
      terminal: lead,
      text: 'node -e "setInterval(() => {}, 1e9)"',
      enter: true
    })
    await expect
      .poll(
        async () =>
          (
            await client.call<{ registered: boolean }>('game.leadRegister', {
              terminalHandle: lead,
              project: 'e2e',
              label: 'Alfred'
            })
          ).result.registered
      )
      .toBe(true)
    await emitCodexHookStatus(await readHookEndpoint(electronApp), {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'working',
      prompt: 'Lead the team'
    })
    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Failed scan',
      from: lead
    })
    const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
      spec: 'Work on ORCA-1133',
      taskTitle: 'ORCA-1133',
      run: run.result.run.id,
      callerTerminalHandle: lead
    })

    // A healthy scan first, so the failure below replaces a cached success as it did at launch.
    await waitForRuntimeWorktree(client, worktreeId)
    // Why hide .git: it is the one way to make the runtime's own `git worktree list` fail on demand.
    hiddenGit = {
      from: path.join(worktreePath, '.git'),
      to: path.join(worktreePath, '.git-hidden-orca-1133')
    }
    renameSync(hiddenGit.from, hiddenGit.to)
    await expect
      .poll(() => runtimeListsWorktree(client, worktreeId), {
        timeout: 60_000,
        message: 'the runtime never ran a failed scan with .git hidden'
      })
      .toBe(false)
    renameSync(hiddenGit.to, hiddenGit.from)
    hiddenGit = null
    // The repo is whole again, yet the backoff still answers with the failed scan's zero rows.
    expect(await runtimeListsWorktree(client, worktreeId)).toBe(false)

    const started = await client.call<{
      effects: { kind: string; role?: string; id?: string }[]
    }>('orchestration.workerStart', {
      task: task.result.task.id,
      from: lead,
      worktree: `id:${worktreeId}`,
      displayName: 'ORCA-1133',
      agent: 'codex',
      timeoutMs: 20_000
    })
    const handle = started.result.effects.find(
      (effect) => effect.kind === 'terminal' && effect.role === 'agent'
    )?.id
    expect(handle, 'workerStart opened no agent terminal').toBeTruthy()
    const listed = await client.call<{ terminals: { handle: string; worktreeId: string }[] }>(
      'terminal.list'
    )
    expect(listed.result.terminals.find((one) => one.handle === handle)?.worktreeId).toBe(
      worktreeId
    )
  } finally {
    if (hiddenGit) {
      renameSync(hiddenGit.to, hiddenGit.from)
    }
    agent.dispose()
  }
})

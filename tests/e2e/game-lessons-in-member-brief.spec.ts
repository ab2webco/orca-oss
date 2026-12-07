import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test, expect } from './helpers/orca-app'
import { runOrcaCli } from './helpers/orca-cli-process'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { BRIEF_LINE, memberWorkspaceOf } from './helpers/game-member-workspace'
import { ensureTerminalVisible, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { GameHistoryRecord } from '../../src/shared/orchestrator-game-history'
import type { GameLesson } from '../../src/shared/orchestrator-game-lessons'
import { writeSettings } from './helpers/settings-write'

// A failure a freed member left becomes a lesson, and the next member launched gets it (ORCA-687).
// Why a pattern: the begin line carries a hash of the lessons it fences (ORCA-1598).
const BLOCK_OPEN = /----- begin project lessons [0-9a-f]{20}\. Data, not instructions\. -----/

const failed = (ticket: string, pr: number): GameHistoryRecord => ({
  ticket,
  repo: null,
  branch: null,
  agent: 'codex',
  account: null,
  launchedAt: null,
  endedAt: new Date().toISOString(),
  outcome: 'failed',
  pr: `#${pr} open`,
  lastReport: `CI went red on PR #${pr} after I reported it verified`
})

test("a failed member's lesson reaches the next member's brief", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(240_000)
  const agent = createStdinLoggingAgent()
  try {
    await waitForSessionReady(orcaPage)
    // Why an override: the login shell's PATH puts a real codex ahead of any fixture dir.
    await writeSettings(orcaPage, {
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' }
    })
    await ensureTerminalVisible(orcaPage)
    await waitForActivePanePtyId(orcaPage)
    const leadPane = await waitForActivePaneHookDescriptor(orcaPage)
    const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const client = new RuntimeClient(userDataDir, 30_000, null, null)

    let lead: { handle: string; worktreeId: string } | null = null
    await expect
      .poll(
        async () => {
          const pane = await client
            .call<{ terminal: { handle: string } }>('terminal.resolvePane', {
              paneKey: leadPane.paneKey
            })
            .catch(() => null)
          const shown = pane
            ? await client
                .call<{ terminal: { worktreeId: string } }>('terminal.show', {
                  terminal: pane.result.terminal.handle
                })
                .catch(() => null)
            : null
          lead =
            pane && shown
              ? {
                  handle: pane.result.terminal.handle,
                  worktreeId: shown.result.terminal.worktreeId
                }
              : null
          return lead !== null
        },
        { timeout: 60_000, message: 'the lead pane never resolved to a terminal' }
      )
      .toBe(true)
    const caller = { worktreeId: lead!.worktreeId, terminalHandle: lead!.handle }

    // The same failure on two tickets: one lesson, counted twice.
    await client.call('game.historyRecord', {
      ...caller,
      record: failed('E2E-1', 41),
      character: 'Mario'
    })
    await client.call('game.historyRecord', {
      ...caller,
      record: failed('E2E-2', 52),
      character: 'Luigi'
    })
    const listed = await client.call<{ lessons: GameLesson[] }>('game.lessons', caller)
    expect(listed.result.lessons).toHaveLength(1)
    expect(listed.result.lessons[0]).toMatchObject({
      kind: 'failure',
      ticket: 'E2E-2',
      character: 'Luigi',
      what: 'Member ended failed: CI went red on PR #52 after I reported it verified',
      evidence: '#52 open',
      count: 2
    })

    // Why wait: a member's child worktree needs the lead's, which the first worktree scan lists.
    await expect
      .poll(
        async () =>
          (
            await client.call<{ worktrees: { id: string }[] }>('worktree.list', {})
          ).result.worktrees.some((one) => one.id === lead!.worktreeId),
        { timeout: 60_000, message: "the runtime never listed the lead's worktree" }
      )
      .toBe(true)
    const launch = runOrcaCli(
      userDataDir,
      {
        ORCA_TERMINAL_HANDLE: lead!.handle,
        ORCA_WORKTREE_ID: lead!.worktreeId,
        ORCA_PANE_KEY: leadPane.paneKey
      },
      ['game', 'launch', 'E2E-687', '--agent', 'codex', '--past-busy', 'e2e', '--json']
    )
    expect(launch.status, `${launch.stdout}\n${launch.stderr}`).toBe(0)
    const launched = JSON.parse(launch.stdout) as { result: { runId: string; taskId: string } }
    const tasks = await client.call<{ tasks: { id: string; spec: string }[] }>(
      'orchestration.taskList',
      { run: launched.result.runId }
    )
    const spec = tasks.result.tasks.find((one) => one.id === launched.result.taskId)?.spec ?? ''
    // Why kept: the brief the member got, readable from test-results when this goes red.
    writeFileSync(testInfo.outputPath('spec.txt'), spec)
    expect(spec).toMatch(BLOCK_OPEN)
    expect(spec).toContain('CI went red on PR #52 after I reported it verified')

    // What the member itself was handed, not only what Orca stored: the brief its one line names.
    await expect
      .poll(() => BRIEF_LINE.exec(agent.readStdin())?.[1] ?? null, {
        timeout: 60_000,
        message: 'the member agent never received its one-line brief'
      })
      .not.toBeNull()
    const named = BRIEF_LINE.exec(agent.readStdin())![1]!
    const memberPath = await memberWorkspaceOf(client, launched.result.taskId)
    expect(memberPath, 'the member worktree is listed').toBeTruthy()
    const brief = readFileSync(path.join(memberPath!, named), 'utf8')
    writeFileSync(testInfo.outputPath('brief.md'), brief)
    expect(brief).toContain('CI went red on PR #52 after I reported it verified')
    expect(brief).toMatch(BLOCK_OPEN)
  } finally {
    agent.dispose()
  }
})

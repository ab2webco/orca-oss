import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { PROTOCOL_VERSION } from '../../src/main/daemon/types'
import {
  HOST_TERMINAL_SURFACE_SEPARATOR,
  toWebTerminalSurfaceTabId
} from '../../src/shared/terminal-surface-id'
import { expect, test } from './helpers/orca-app'
import { TEST_REPO_PATH_FILE } from './global-setup'
import {
  createRuntimeDesktopPairingOffer,
  launchPairedElectronClient,
  type PairedElectronClient
} from './helpers/paired-electron-client'
import { attachRepoAndOpenTerminal, createRestartSession } from './helpers/orca-restart'
import { settlePairedCleanupCall } from './helpers/paired-cleanup-call-budget'
import { withTimeout } from './helpers/electron-process-shutdown'
import { waitForTabParked } from './helpers/terminal-hidden-parking'
import {
  describeTerminalFixture,
  expectTerminalFixtureRunning,
  readTerminalFixtureState,
  terminalSinkFixtureSource
} from './helpers/terminal-fixture-lifecycle'
import {
  attachFailureEvidence,
  capturePageWarnings,
  captureProcessOutput,
  createFailureEvidenceLog,
  type FailureEvidenceLog
} from './helpers/failure-evidence-log'
import {
  collectUnresponsiveRendererEvidence,
  evaluateWithinRendererBudget
} from './helpers/unresponsive-renderer-evidence'

const PARK_DELAY_MS = 2_000
const scratch = mkdtempSync(path.join(os.tmpdir(), 'orca-paired-host-restart-background-'))
const fixturePath = path.join(scratch, 'paired-host-restart-terminal.mjs')
const backlogPath = path.join(scratch, 'daemon-stream-backlog.jsonl')

writeFileSync(fixturePath, terminalSinkFixtureSource())

test.afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
})

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`
}

function fixtureCommand(sinkPath: string): string {
  const command = [process.execPath, fixturePath, sinkPath]
  return process.platform === 'win32'
    ? command.map((value) => `"${value.replaceAll('"', '""')}"`).join(' ')
    : command.map(shellQuote).join(' ')
}

function seededRepoPathOrSkip(): string {
  const repoPath = existsSync(TEST_REPO_PATH_FILE)
    ? readFileSync(TEST_REPO_PATH_FILE, 'utf8').trim()
    : ''
  test.skip(!repoPath || !existsSync(repoPath), 'Global setup did not produce a seeded test repo')
  return repoPath
}

function readDaemonPid(userDataDir: string): number {
  const value = JSON.parse(
    readFileSync(path.join(userDataDir, 'daemon', `daemon-v${PROTOCOL_VERSION}.pid`), 'utf8')
  ) as { pid?: unknown }
  if (typeof value.pid !== 'number') {
    throw new Error('Daemon pid file did not contain a numeric pid')
  }
  return value.pid
}

type BacklogEntry = {
  atMs?: number
  background?: boolean
  backgroundedSessionIdSuffixes?: string[]
  event?: string
  sessionIdSuffix?: string
}

function readBacklogEntries(): BacklogEntry[] {
  try {
    return readFileSync(backlogPath, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as BacklogEntry]
        } catch {
          return []
        }
      })
  } catch {
    return []
  }
}

function readText(filePath: string): string {
  try {
    return readFileSync(filePath, 'utf8')
  } catch {
    return ''
  }
}

async function callRuntime<TResult>(
  page: Page,
  environmentId: string,
  method: string,
  params: unknown
): Promise<TResult> {
  return page.evaluate(
    async ({ environmentId, method, params }) => {
      const response = await window.api.runtimeEnvironments.call({
        selector: environmentId,
        method,
        params
      })
      if (!response.ok) {
        throw new Error(`${response.error.code}: ${response.error.message}`)
      }
      return response.result
    },
    { environmentId, method, params }
  ) as Promise<TResult>
}

type HostTerminal = {
  handle: string
  parentTabId: string
  ptyId: string
  sinkPath: string
  webTabId: string
}

async function createHostTerminal(
  client: PairedElectronClient,
  worktreeId: string,
  name: string
): Promise<HostTerminal> {
  const sinkPath = path.join(scratch, `${name}.log`)
  const created = await callRuntime<{
    tab: { id: string; parentTabId: string; terminal: string | null }
  }>(client.page, client.environmentId, 'session.tabs.createTerminal', {
    worktree: `id:${worktreeId}`,
    command: fixtureCommand(sinkPath),
    activate: false,
    select: false,
    navigation: 'caller'
  })
  if (!created.tab.terminal) {
    throw new Error('Host did not publish the fixture terminal')
  }
  const shown = await callRuntime<{ terminal: { ptyId: string | null } }>(
    client.page,
    client.environmentId,
    'terminal.show',
    { terminal: created.tab.terminal }
  )
  if (!shown.terminal.ptyId) {
    throw new Error('Host fixture terminal has no PTY')
  }
  const parentTabId =
    created.tab.parentTabId || created.tab.id.split(HOST_TERMINAL_SURFACE_SEPARATOR)[0]
  return {
    handle: created.tab.terminal,
    parentTabId,
    ptyId: shown.terminal.ptyId,
    sinkPath,
    webTabId: toWebTerminalSurfaceTabId(parentTabId)
  }
}

async function findTerminalHandle(
  client: PairedElectronClient,
  worktreeId: string,
  parentTabId: string
): Promise<string> {
  let terminal: string | null = null
  await expect
    .poll(
      async () => {
        const snapshot = await callRuntime<{
          tabs: { type: string; parentTabId?: string; terminal?: string | null }[]
        }>(client.page, client.environmentId, 'session.tabs.list', {
          worktree: `id:${worktreeId}`
        })
        terminal =
          snapshot.tabs.find((tab) => tab.type === 'terminal' && tab.parentTabId === parentTabId)
            ?.terminal ?? null
        return terminal
      },
      { timeout: 30_000, message: `Host did not republish terminal tab ${parentTabId}` }
    )
    .not.toBeNull()
  if (!terminal) {
    throw new Error(`Host did not republish terminal tab ${parentTabId}`)
  }
  return terminal
}

async function openClientTab(
  client: PairedElectronClient,
  worktreeId: string,
  webTabId: string
): Promise<void> {
  const { page } = client
  const mirrored = `Client never mirrored host tab ${webTabId}`
  // Why: a renderer that stops answering gives the poll one sample and a bare timeout (ORCA-826); name the stall instead.
  await expect
    .poll(
      () =>
        evaluateWithinRendererBudget(
          () =>
            page.evaluate(
              ({ worktreeId, webTabId }) =>
                (window.__store?.getState().tabsByWorktree[worktreeId] ?? []).some(
                  (tab) => tab.id === webTabId
                ),
              { worktreeId, webTabId }
            ),
          () => collectUnresponsiveRendererEvidence(client.app),
          { label: mirrored }
        ),
      { timeout: 60_000, message: mirrored }
    )
    .toBe(true)
  await page.evaluate(
    ({ worktreeId, webTabId }) => {
      const state = window.__store?.getState()
      state?.setActiveView('terminal')
      state?.setActiveWorktree(worktreeId)
      state?.setActiveTab(webTabId)
      state?.setActiveTabType('terminal')
    },
    { worktreeId, webTabId }
  )
  await expect
    .poll(() => page.evaluate((id) => window.__paneManagers?.has(id) ?? false, webTabId), {
      timeout: 60_000,
      message: `Client pane for ${webTabId} did not mount`
    })
    .toBe(true)
}

async function readPaneContent(page: Page, webTabId: string): Promise<string> {
  return page.evaluate((id) => {
    const manager = window.__paneManagers?.get(id)
    const pane = manager?.getActivePane?.() ?? manager?.getPanes?.()[0] ?? null
    return pane?.serializeAddon?.serialize?.() ?? ''
  }, webTabId)
}

// Why: the renderer's pty-connect console never reaches the job log, so read the ring buffer directly.
async function readPtyConnectDiagnostics(page: Page): Promise<string> {
  return page
    .evaluate(() =>
      ((globalThis as typeof globalThis & { __ptyConnectDiag?: string[] }).__ptyConnectDiag ?? [])
        .slice(-12)
        .join(' | ')
    )
    .catch(() => 'unavailable')
}

// Why: this runs on the failure path before the evidence attaches, so a busy client renderer must not hold it until the suite timeout.
async function readClientPanePtyId(page: Page, webTabId: string): Promise<string | null> {
  return withTimeout(
    page.evaluate((id) => {
      const manager = window.__paneManagers?.get(id)
      const pane = manager?.getActivePane?.() ?? manager?.getPanes?.()[0] ?? null
      return pane?.container.dataset.ptyId ?? null
    }, webTabId),
    5_000,
    'client pane read timed out after 5 s'
  ).catch(() => null)
}

async function resolveHostPtyIdForHandle(
  client: PairedElectronClient,
  worktreeId: string,
  handle: string
): Promise<string> {
  const snapshot = await withTimeout(
    callRuntime<{ tabs: { terminal?: string | null; ptyId?: string | null }[] }>(
      client.page,
      client.environmentId,
      'session.tabs.list',
      { worktree: `id:${worktreeId}` }
    ),
    5_000,
    'session.tabs.list timed out after 5 s'
  )
  const ptyId = snapshot.tabs.find((tab) => tab.terminal === handle)?.ptyId
  if (!ptyId) {
    throw new Error(`host lists no PTY for handle ${handle}`)
  }
  return ptyId
}

// Why: a key that reaches a bare shell means the fixture died (H1) or the pane attached another PTY (H2); say which, or that it is neither (ORCA-1648).
async function describeTypedKeyVerdict(
  client: PairedElectronClient,
  worktreeId: string | null,
  terminal: HostTerminal,
  marker: string
): Promise<string> {
  const fixture = readTerminalFixtureState(terminal.sinkPath)
  if (fixture.kind === 'ended') {
    return `H1: the ${marker} fixture (pid ${fixture.pid}) exited (${fixture.how})`
  }
  if (fixture.kind === 'not-started') {
    return `unknown: the ${marker} fixture never recorded a start`
  }
  const panePtyId = await readClientPanePtyId(client.page, terminal.webTabId)
  const handle = panePtyId?.split('@@').at(-1)
  if (!worktreeId || !handle) {
    return `unknown: the ${marker} fixture is alive (pid ${fixture.pid}) but the client pane PTY is ${panePtyId ?? 'not mounted'}`
  }
  let paneHostPtyId: string
  try {
    paneHostPtyId = await resolveHostPtyIdForHandle(client, worktreeId, handle)
  } catch (error) {
    return `unknown: the ${marker} fixture is alive (pid ${fixture.pid}) but client pane ${panePtyId} did not resolve to a host PTY (${String(error)})`
  }
  return paneHostPtyId === terminal.ptyId
    ? `neither: the ${marker} fixture is alive (pid ${fixture.pid}) and the client pane is on its PTY ${terminal.ptyId}`
    : `H2: the ${marker} fixture is alive (pid ${fixture.pid}) on PTY ${terminal.ptyId}, but the client pane is attached to PTY ${paneHostPtyId}`
}

async function waitForPaneConnected(
  page: Page,
  webTabId: string,
  evidence: FailureEvidenceLog
): Promise<void> {
  // Why: "never connected" alone cannot name the stuck path; keep every distinct state the poll saw.
  const observed: string[] = []
  try {
    await expect
      .poll(
        async () => {
          const state = await page.evaluate((id) => {
            const manager = window.__paneManagers?.get(id)
            const pane = manager?.getActivePane?.() ?? manager?.getPanes?.()[0] ?? null
            if (!pane) {
              return 'no-pane'
            }
            const { ptyRecoveryState, ptyRecoveryAttempt, ptyRecoveryEpoch, ptyRecoveryFlags } =
              pane.container.dataset
            return `${ptyRecoveryState ?? 'unset'}/epoch:${ptyRecoveryEpoch ?? '?'}/attempt:${ptyRecoveryAttempt ?? '?'}/${ptyRecoveryFlags ?? 'no-flags'}`
          }, webTabId)
          if (observed.at(-1) !== state) {
            observed.push(state)
            evidence.append(`pane-recovery ${webTabId}`, state)
          }
          return state.split('/')[0]
        },
        { timeout: 30_000, message: `Pane ${webTabId} never completed transport recovery` }
      )
      .toBe('connected')
    // Why: a signal only printed on failure cannot be told from one every run prints; keep the passing control.
    console.log(
      `[pane-connected] ${webTabId} observed ${observed.join(' -> ')}; pty-connect ${(await readPtyConnectDiagnostics(page)) || 'none'}`
    )
  } catch (error) {
    // Why: an offline pane at epoch 0 never attached, so the connect branch it took is the diagnosis.
    const connectDiagnostics = await readPtyConnectDiagnostics(page)
    throw new Error(
      `Pane ${webTabId} never completed transport recovery; observed ${observed.join(' -> ') || 'nothing'}; pty-connect ${connectDiagnostics || 'none'}`,
      { cause: error }
    )
  }
}

async function expectTerminalInteractive(
  client: PairedElectronClient,
  target: HostTerminal,
  marker: string
): Promise<void> {
  // Why: connected and foregrounded cannot tell a live fixture from the bare shell under it (ORCA-1648).
  expectTerminalFixtureRunning(target.sinkPath, marker)
  await client.page.evaluate((id) => {
    const manager = window.__paneManagers?.get(id)
    const pane = manager?.getActivePane?.() ?? manager?.getPanes?.()[0] ?? null
    if (!pane) {
      throw new Error(`No pane mounted for ${id}`)
    }
    pane.terminal.focus()
    const textarea = pane.container.querySelector('.xterm-helper-textarea') as HTMLTextAreaElement
    textarea.focus()
  }, target.webTabId)
  await client.page.keyboard.type(marker)
  await client.page.keyboard.press('Enter')
  await expect.poll(() => readText(target.sinkPath), { timeout: 15_000 }).toContain(marker)
  await expect
    .poll(() => readPaneContent(client.page, target.webTabId), { timeout: 15_000 })
    .toContain(`LIVE:${marker}`)
}

async function moveHostAwayFromWorktree(page: Page, targetWorktreeId: string): Promise<string> {
  const missing = 'Host fixture needs a second worktree for inactive-workspace restart coverage'
  let alternateWorktreeId: string | null = null
  // Why: the seeded secondary is external and surfaces only after the visibility refetch, which trails under load.
  await expect
    .poll(
      async () => {
        alternateWorktreeId = await page.evaluate(async (targetId) => {
          const store = window.__store
          const target = store
            ?.getState()
            .allWorktrees()
            .find((worktree) => worktree.id === targetId)
          if (!store || !target) {
            return null
          }
          await store.getState().fetchWorktrees(target.repoId)
          const alternate = store
            .getState()
            .allWorktrees()
            .find((worktree) => worktree.id !== targetId)
          return alternate?.id ?? null
        }, targetWorktreeId)
        return alternateWorktreeId
      },
      { timeout: 30_000, message: missing }
    )
    .not.toBeNull()
  if (!alternateWorktreeId) {
    throw new Error(missing)
  }
  await page.evaluate((alternateId) => {
    const state = window.__store?.getState()
    state?.setActiveView('editor')
    state?.setActiveWorktree(alternateId)
  }, alternateWorktreeId)
  await expect
    .poll(() => page.evaluate(() => window.__store?.getState().activeWorktreeId ?? null))
    .toBe(alternateWorktreeId)
  return alternateWorktreeId
}

test('foregrounds a preserved daemon PTY after the paired host relaunches', async ({
  flushRendererRecoveryEvidenceQueue
}, testInfo) => {
  void flushRendererRecoveryEvidenceQueue
  test.setTimeout(360_000)
  const repoPath = seededRepoPathOrSkip()
  writeFileSync(backlogPath, '')
  const previousParkDelay = process.env.ORCA_E2E_TERMINAL_PARKING_DELAY_MS
  process.env.ORCA_E2E_TERMINAL_PARKING_DELAY_MS = String(PARK_DELAY_MS)
  const session = createRestartSession(testInfo, {
    ORCA_DAEMON_STREAM_BACKLOG_FILE: backlogPath
  })
  // Why: ORCA-946/ORCA-564 fail rarely and only in CI, where host logs and client warnings were never kept.
  const evidence = createFailureEvidenceLog({ homeDirs: [os.homedir(), session.userDataDir] })
  let firstHost: ElectronApplication | null = null
  let secondHost: ElectronApplication | null = null
  let client: PairedElectronClient | null = null
  const terminals: HostTerminal[] = []
  let evidenceWorktreeId: string | null = null
  let typing: { terminal: HostTerminal; marker: string } | null = null
  try {
    const first = await session.launch()
    firstHost = first.app
    captureProcessOutput(evidence, 'host-1 process', first.app)
    const worktreeId = await attachRepoAndOpenTerminal(first.page, repoPath)
    evidenceWorktreeId = worktreeId
    const daemonPid = readDaemonPid(session.userDataDir)
    client = await launchPairedElectronClient(
      await createRuntimeDesktopPairingOffer(first.page),
      testInfo,
      'host-restart-background-sync'
    )
    capturePageWarnings(evidence, 'client renderer', client.page)
    await expect
      .poll(
        () =>
          client!.page.evaluate(
            (id) =>
              window.__store
                ?.getState()
                .allWorktrees()
                .some((worktree) => worktree.id === id) ?? false,
            worktreeId
          ),
        { timeout: 60_000, message: 'Paired client never saw the host worktree' }
      )
      .toBe(true)

    const target = await createHostTerminal(client, worktreeId, 'target')
    const firstDecoy = await createHostTerminal(client, worktreeId, 'first-decoy')
    const parkingDecoy = await createHostTerminal(client, worktreeId, 'parking-decoy')
    terminals.push(target, firstDecoy, parkingDecoy)
    await openClientTab(client, worktreeId, target.webTabId)
    await expect
      .poll(() => readPaneContent(client!.page, target.webTabId), { timeout: 30_000 })
      .toContain('READY')
    await openClientTab(client, worktreeId, firstDecoy.webTabId)
    await openClientTab(client, worktreeId, parkingDecoy.webTabId)
    await waitForTabParked(client.page, target.webTabId, { parkDelayMs: PARK_DELAY_MS })

    const targetSuffix = target.ptyId.slice(-10)
    await expect
      .poll(
        () =>
          readBacklogEntries()
            .findLast((entry) => entry.backgroundedSessionIdSuffixes)
            ?.backgroundedSessionIdSuffixes?.includes(targetSuffix) ?? false,
        { timeout: 15_000, message: 'Daemon never retained the target background hint' }
      )
      .toBe(true)

    const alternateHostWorktreeId = await moveHostAwayFromWorktree(first.page, worktreeId)
    evidence.append('test phases', 'closing host-1')
    await session.close(firstHost)
    firstHost = null
    evidence.append('test phases', 'host-1 closed; relaunching')
    const foregroundEventStartMs = Date.now()
    const second = await session.launch()
    secondHost = second.app
    captureProcessOutput(evidence, 'host-2 process', second.app)
    evidence.append('test phases', 'host-2 launched')
    await second.page.waitForFunction(
      (expectedId) =>
        window.__store?.getState().workspaceSessionReady === true &&
        window.__store?.getState().activeWorktreeId === expectedId,
      alternateHostWorktreeId,
      { timeout: 30_000 }
    )
    expect(readDaemonPid(session.userDataDir), 'daemon must survive the host relaunch').toBe(
      daemonPid
    )
    await openClientTab(client, worktreeId, target.webTabId)
    await expect
      .poll(
        () =>
          client!.page.evaluate(async (selector) => {
            const response = await window.api.runtimeEnvironments.connect({ selector })
            return response.ok
          }, client!.environmentId),
        { timeout: 60_000, message: 'Paired client never reconnected to the relaunched host' }
      )
      .toBe(true)

    await waitForPaneConnected(client.page, target.webTabId, evidence)
    await expect
      .poll(
        () =>
          readBacklogEntries().some(
            (entry) =>
              (entry.atMs ?? 0) >= foregroundEventStartMs &&
              entry.event === 'setSessionBackground' &&
              entry.sessionIdSuffix === targetSuffix &&
              entry.background === false
          ),
        { timeout: 15_000, message: 'Relaunched host never foregrounded the preserved PTY' }
      )
      .toBe(true)
    typing = { terminal: target, marker: 'x' }
    await expectTerminalInteractive(client, target, 'x')
    typing = null
    target.handle = await findTerminalHandle(client, worktreeId, target.parentTabId)
    // Why: a relaunched host must keep every restored tab, not only those whose PTYs were reattached first (ORCA-946).
    await expect
      .poll(
        async () => {
          const snapshot = await callRuntime<{ tabs: { type: string; parentTabId?: string }[] }>(
            client!.page,
            client!.environmentId,
            'session.tabs.list',
            { worktree: `id:${worktreeId}` }
          )
          const listed = new Set(
            snapshot.tabs.filter((tab) => tab.type === 'terminal').map((tab) => tab.parentTabId)
          )
          return [firstDecoy, parkingDecoy]
            .filter((terminal) => !listed.has(terminal.parentTabId))
            .map((terminal) => terminal.parentTabId)
        },
        { timeout: 15_000, message: 'Relaunched host dropped restored terminal tabs' }
      )
      .toEqual([])

    const reconnectControl = await createHostTerminal(client, worktreeId, 'reconnect-control')
    terminals.push(reconnectControl)
    expect(reconnectControl.ptyId).not.toBe(target.ptyId)
    await openClientTab(client, worktreeId, reconnectControl.webTabId)
    await waitForPaneConnected(client.page, reconnectControl.webTabId, evidence)
    typing = { terminal: reconnectControl, marker: 'y' }
    await expectTerminalInteractive(client, reconnectControl, 'y')
    typing = null
  } catch (error) {
    for (const terminal of terminals) {
      evidence.append(
        `fixture ${path.basename(terminal.sinkPath)}`,
        describeTerminalFixture(terminal.sinkPath)
      )
    }
    evidence.append(
      'typed key verdict',
      typing && client
        ? await describeTypedKeyVerdict(client, evidenceWorktreeId, typing.terminal, typing.marker)
        : 'no typed-key check was in flight'
    )
    await attachFailureEvidence(evidence, testInfo, 'host-restart-failure-evidence.txt')
    throw error
  } finally {
    if (client) {
      for (const terminal of terminals) {
        // Why: a dead paired transport never settles this RPC, and a cleanup that outlives the failure hides it behind a suite timeout.
        await settlePairedCleanupCall(
          callRuntime(client.page, client.environmentId, 'terminal.closeTab', {
            terminal: terminal.handle
          })
        )
      }
      await client.dispose()
    }
    if (secondHost) {
      await session.close(secondHost)
    }
    if (firstHost) {
      await session.close(firstHost)
    }
    await session.dispose()
    if (previousParkDelay === undefined) {
      delete process.env.ORCA_E2E_TERMINAL_PARKING_DELAY_MS
    } else {
      process.env.ORCA_E2E_TERMINAL_PARKING_DELAY_MS = previousParkDelay
    }
  }
})

import { describe, expect, it, vi } from 'vitest'
import type { AutoSwitchAccountsSnapshot } from '../../shared/agent-rate-limit-account-choice'
import type { ClaudeManagedAccountSummary } from '../../shared/managed-account-types'
import type { ProviderRateLimits, RateLimitState } from '../../shared/rate-limit-types'
import {
  ClaudeUsageLimitAutoSwitch,
  isLocalClaudeTurnEnd,
  type ClaudeTurnEndEvent,
  type ClaudeUsageLimitAutoSwitchDeps
} from './claude-usage-limit-auto-switch'

const LIMIT_TAIL = "⎿ You've hit your usage limit · resets 3pm\n> "
const VERIFIED_AT = 2_000

function limits(usedPercent: number, updatedAt = VERIFIED_AT): ProviderRateLimits {
  return {
    provider: 'claude',
    session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    updatedAt,
    error: null,
    status: 'ok'
  }
}

function account(id: string, authMethod = 'oauth'): ClaudeManagedAccountSummary {
  return {
    id,
    email: `${id}@example.com`,
    managedAuthRuntime: 'host',
    authMethod: authMethod as ClaudeManagedAccountSummary['authMethod'],
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1
  }
}

function snapshot(usage: Record<string, ProviderRateLimits>): AutoSwitchAccountsSnapshot {
  const rateLimits = {
    claude: null,
    claudeTarget: { runtime: 'host', wslDistro: null },
    codexTarget: { runtime: 'host', wslDistro: null },
    inactiveClaudeAccounts: Object.entries(usage).map(([accountId, rateLimits]) => ({
      accountId,
      rateLimits,
      updatedAt: rateLimits.updatedAt,
      isFetching: false
    })),
    inactiveCodexAccounts: []
  } as unknown as RateLimitState
  return {
    claude: {
      accounts: [
        account('spent'),
        account('busy'),
        account('free'),
        account('gateway', 'custom-endpoint')
      ],
      activeAccountId: 'global',
      activeAccountIdsByRuntime: { host: 'global', wsl: {} }
    },
    codex: {
      accounts: [],
      activeAccountId: null,
      activeAccountIdsByRuntime: { host: null, wsl: {} }
    },
    rateLimits
  }
}

const turnEnd = (overrides: Partial<ClaudeTurnEndEvent> = {}): ClaudeTurnEndEvent => ({
  paneKey: 'tab-1:1',
  hookEventName: 'StopFailure',
  connectionId: null,
  payload: { state: 'done', agentType: 'claude' },
  ...overrides
})

function setup(overrides: Partial<ClaudeUsageLimitAutoSwitchDeps> = {}) {
  const deps: ClaudeUsageLimitAutoSwitchDeps = {
    settings: () => ({ enabled: true, failoverAccountConfigured: false }),
    paneOf: () => ({ terminal: 'term_member', ptyId: 'pty-1' }),
    readTail: vi.fn(async () => LIMIT_TAIL),
    injectedAccountIdOf: () => 'spent',
    refreshQuota: vi.fn(async () => undefined),
    accounts: () =>
      snapshot({ spent: limits(100), busy: limits(80), free: limits(10), gateway: limits(0) }),
    switchTerminal: vi.fn(async () => ({ ok: true as const })),
    report: vi.fn(),
    now: () => VERIFIED_AT - 1,
    ...overrides
  }
  return { deps, autoSwitch: new ClaudeUsageLimitAutoSwitch(deps) }
}

describe('isLocalClaudeTurnEnd', () => {
  it('takes a local Claude Stop or StopFailure and nothing else', () => {
    expect(isLocalClaudeTurnEnd(turnEnd())).toBe(true)
    expect(isLocalClaudeTurnEnd(turnEnd({ hookEventName: 'Stop' }))).toBe(true)
    expect(
      isLocalClaudeTurnEnd(turnEnd({ payload: { state: 'working', agentType: 'claude' } }))
    ).toBe(false)
    expect(isLocalClaudeTurnEnd(turnEnd({ hookEventName: 'PostToolUse' }))).toBe(false)
    expect(isLocalClaudeTurnEnd(turnEnd({ connectionId: 'ssh-1' }))).toBe(false)
    expect(isLocalClaudeTurnEnd(turnEnd({ isReplay: true }))).toBe(false)
    expect(isLocalClaudeTurnEnd(turnEnd({ payload: { state: 'done', agentType: 'codex' } }))).toBe(
      false
    )
  })
})

describe('ClaudeUsageLimitAutoSwitch', () => {
  it('moves a pane whose turn ended on its spent account to the account with the most quota', async () => {
    const { deps, autoSwitch } = setup()

    const outcome = await autoSwitch.handle('tab-1:1')

    expect(deps.refreshQuota).toHaveBeenCalledOnce()
    expect(deps.switchTerminal).toHaveBeenCalledWith({
      terminal: 'term_member',
      targetAccountId: 'free'
    })
    expect(outcome).toEqual({
      outcome: 'switched',
      paneKey: 'tab-1:1',
      terminal: 'term_member',
      fromAccountId: 'spent',
      toAccountId: 'free',
      toLabel: 'free@example.com'
    })
  })

  it('reports the move from a turn-end event, with no window involved', async () => {
    const { deps, autoSwitch } = setup()

    autoSwitch.observe(turnEnd())
    await vi.waitFor(() => expect(deps.report).toHaveBeenCalledOnce())

    expect(deps.report).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'switched' }))
  })

  it('handles one turn end per pane at a time', async () => {
    let release = (): void => {}
    const switchTerminal = vi.fn(
      () =>
        new Promise<{ ok: true }>((resolve) => {
          release = () => resolve({ ok: true })
        })
    )
    const { deps, autoSwitch } = setup({ switchTerminal })

    autoSwitch.observe(turnEnd())
    await vi.waitFor(() => expect(switchTerminal).toHaveBeenCalledOnce())
    autoSwitch.observe(turnEnd({ hookEventName: 'Stop' }))
    release()
    await vi.waitFor(() => expect(deps.report).toHaveBeenCalledOnce())

    expect(switchTerminal).toHaveBeenCalledOnce()
  })

  it('leaves a pane alone when its turn did not end on a limit', async () => {
    const { deps, autoSwitch } = setup({ readTail: vi.fn(async () => 'All tests pass.\n> ') })

    expect(await autoSwitch.handle('tab-1:1')).toBeNull()
    expect(deps.refreshQuota).not.toHaveBeenCalled()
    expect(deps.switchTerminal).not.toHaveBeenCalled()
  })

  it('ignores old limit text once the pane account reads fresh quota', async () => {
    const { deps, autoSwitch } = setup({
      accounts: () => snapshot({ spent: limits(40), free: limits(10) })
    })

    expect(await autoSwitch.handle('tab-1:1')).toBeNull()
    expect(deps.switchTerminal).not.toHaveBeenCalled()
  })

  it('leaves panes the window drives: no managed account, or a last-resort failover set', async () => {
    const shared = setup({ injectedAccountIdOf: () => null })
    const failover = setup({
      settings: () => ({ enabled: true, failoverAccountConfigured: true })
    })

    expect(await shared.autoSwitch.handle('tab-1:1')).toBeNull()
    expect(await failover.autoSwitch.handle('tab-1:1')).toBeNull()
    expect(shared.deps.switchTerminal).not.toHaveBeenCalled()
    expect(failover.deps.switchTerminal).not.toHaveBeenCalled()
  })

  it('stands aside, recording nothing, when another switch is already moving the pane', async () => {
    const { autoSwitch } = setup({
      switchTerminal: vi.fn(async () => ({
        ok: false as const,
        message: 'already switching',
        concurrent: true as const
      }))
    })

    expect(await autoSwitch.handle('tab-1:1')).toBeNull()
  })

  it('records a stop with why, and never switches, when the pane cannot move', async () => {
    const off = setup({ settings: () => ({ enabled: false, failoverAccountConfigured: false }) })
    const stale = setup({
      accounts: () => snapshot({ spent: limits(40, VERIFIED_AT - 10), free: limits(10) })
    })
    const nowhere = setup({ accounts: () => snapshot({ spent: limits(100), busy: limits(100) }) })
    const refused = setup({
      switchTerminal: vi.fn(async () => ({ ok: false as const, message: 'transcript missing' }))
    })

    expect(await off.autoSwitch.handle('tab-1:1')).toMatchObject({
      outcome: 'stopped',
      reason: 'automatic account switch is off'
    })
    expect(await stale.autoSwitch.handle('tab-1:1')).toMatchObject({
      outcome: 'stopped',
      reason: 'its account quota could not be read after the limit'
    })
    expect(await nowhere.autoSwitch.handle('tab-1:1')).toMatchObject({
      outcome: 'stopped',
      reason: 'no other managed Claude account has quota'
    })
    expect(await refused.autoSwitch.handle('tab-1:1')).toMatchObject({
      outcome: 'stopped',
      fromAccountId: 'spent',
      reason: 'the switch to free@example.com failed: transcript missing'
    })
    expect(off.deps.switchTerminal).not.toHaveBeenCalled()
    expect(stale.deps.switchTerminal).not.toHaveBeenCalled()
    expect(nowhere.deps.switchTerminal).not.toHaveBeenCalled()
  })
})

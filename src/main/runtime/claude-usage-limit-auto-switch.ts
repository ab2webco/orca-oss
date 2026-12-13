import { detectAgentRateLimitOutput } from '../../shared/agent-rate-limit-detection'
import {
  assessSourceAccountQuota,
  selectAutoSwitchAccount,
  type AutoSwitchAccountsSnapshot
} from '../../shared/agent-rate-limit-account-choice'
import { isRuntimeDrivenClaudeLimitSwitch } from '../../shared/claude-limit-switch-owner'
import type { ClaudeLimitSwitchOutcome } from '../../shared/claude-limit-switch-outcome'

/** The hook fields that tell a Claude turn ended on this runtime's own PTY. */
export type ClaudeTurnEndEvent = {
  paneKey: string
  hookEventName?: string
  connectionId?: string | null
  isReplay?: boolean
  providerSessionOnly?: boolean
  payload: { state: string; agentType?: string }
}

export type ClaudeLimitSwitchResult =
  | { ok: true }
  /** `concurrent`: another switch is already moving this pane, so this one stands aside. */
  | { ok: false; message: string; concurrent?: true }

export type ClaudeUsageLimitAutoSwitchDeps = {
  settings(): { enabled: boolean; failoverAccountConfigured: boolean }
  /** The pane's terminal handle and PTY when this runtime owns it. */
  paneOf(paneKey: string): { terminal: string; ptyId: string } | null
  readTail(terminal: string): Promise<string | null>
  injectedAccountIdOf(ptyId: string): string | null
  /** Re-reads every Claude account's quota so the source's reading postdates the limit. */
  refreshQuota(): Promise<void>
  accounts(): AutoSwitchAccountsSnapshot | null
  switchTerminal(args: {
    terminal: string
    targetAccountId: string
  }): Promise<ClaudeLimitSwitchResult>
  report(outcome: ClaudeLimitSwitchOutcome): void
  now(): number
}

// Why StopFailure too: a turn the API refused on a limit ends there, not on Stop.
const TURN_END_HOOKS = new Set(['Stop', 'StopFailure'])

export function isLocalClaudeTurnEnd(event: ClaudeTurnEndEvent): boolean {
  return (
    event.payload.agentType === 'claude' &&
    event.payload.state === 'done' &&
    TURN_END_HOOKS.has(event.hookEventName ?? '') &&
    !event.connectionId &&
    event.isReplay !== true &&
    event.providerSessionOnly !== true
  )
}

/**
 * Moves a local Claude pane whose turn ended on its account's usage limit onto
 * the managed account with the most quota left, from the runtime that owns the
 * PTY, so it works with no window open and for panes no window has mounted.
 * Waiting for the turn to end means a pane that is busy when the limit text shows
 * is moved once it stops, never interrupted mid-turn (ORCA-1683).
 */
export class ClaudeUsageLimitAutoSwitch {
  private readonly inFlight = new Set<string>()

  constructor(private readonly deps: ClaudeUsageLimitAutoSwitchDeps) {}

  observe(event: ClaudeTurnEndEvent): void {
    if (!isLocalClaudeTurnEnd(event) || this.inFlight.has(event.paneKey)) {
      return
    }
    this.inFlight.add(event.paneKey)
    void this.handle(event.paneKey)
      .then((outcome) => {
        if (outcome) {
          this.deps.report(outcome)
        }
      })
      .catch((error: unknown) => {
        console.warn('[accounts] Claude usage-limit auto-switch failed', {
          paneKey: event.paneKey,
          error
        })
      })
      .finally(() => this.inFlight.delete(event.paneKey))
  }

  /** Null when the turn did not end on a limit, or another path owns the pane. */
  async handle(paneKey: string): Promise<ClaudeLimitSwitchOutcome | null> {
    const pane = this.deps.paneOf(paneKey)
    if (!pane) {
      return null
    }
    const tail = await this.deps.readTail(pane.terminal)
    if (!tail || !detectAgentRateLimitOutput('claude', tail, { tail: '' })) {
      return null
    }
    const fromAccountId = this.deps.injectedAccountIdOf(pane.ptyId)
    const settings = this.deps.settings()
    const sourceIsCustomEndpoint =
      this.deps.accounts()?.claude.accounts.find((account) => account.id === fromAccountId)
        ?.authMethod === 'custom-endpoint'
    if (
      !fromAccountId ||
      !isRuntimeDrivenClaudeLimitSwitch({
        injectedAccountId: fromAccountId,
        sourceIsCustomEndpoint,
        failoverAccountConfigured: settings.failoverAccountConfigured
      })
    ) {
      return null
    }
    const stopped = (reason: string): ClaudeLimitSwitchOutcome => ({
      outcome: 'stopped',
      paneKey,
      terminal: pane.terminal,
      fromAccountId,
      reason
    })
    const verifiedAfter = this.deps.now()
    await this.deps.refreshQuota()
    const accounts = this.deps.accounts()
    if (!accounts) {
      return stopped('account services are not available')
    }
    const target = accounts.rateLimits.claudeTarget ?? { runtime: 'host', wslDistro: null }
    const sourceQuota = assessSourceAccountQuota({
      agent: 'claude',
      accounts,
      target,
      sourceAccountId: fromAccountId,
      verifiedAfter
    })
    if (sourceQuota === 'available') {
      // Why not a stop: the text on screen is older than the account's fresh quota.
      return null
    }
    if (!this.deps.settings().enabled) {
      return stopped('automatic account switch is off')
    }
    if (sourceQuota === 'unknown') {
      return stopped('its account quota could not be read after the limit')
    }
    const candidate = selectAutoSwitchAccount({
      agent: 'claude',
      accounts,
      target,
      sourceAccountId: fromAccountId
    })
    if (!candidate) {
      return stopped('no other managed Claude account has quota')
    }
    const result = await this.deps.switchTerminal({
      terminal: pane.terminal,
      targetAccountId: candidate.accountId
    })
    if (!result.ok && result.concurrent) {
      return null
    }
    return result.ok
      ? {
          outcome: 'switched',
          paneKey,
          terminal: pane.terminal,
          fromAccountId,
          toAccountId: candidate.accountId,
          toLabel: candidate.label
        }
      : stopped(`the switch to ${candidate.label} failed: ${result.message}`)
  }
}

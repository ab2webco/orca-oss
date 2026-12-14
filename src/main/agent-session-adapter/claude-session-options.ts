import type { EffortLevel, ModelInfo, Options } from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentSessionFastModeState,
  AgentSessionModelCatalogResult
} from '../../shared/agent-session/agent-session-wire'
import { AGENT_SESSION_FAILURE_COPY } from '../../shared/agent-session/failures/agent-session-failure-copy'
import type { AgentSessionOptionsResult } from '../../shared/agent-session/options/protocol/agent-session-options-result'
import { decodeStructuredAgentSessionOptionValue } from '../../shared/agent-session/options/selection/structured-agent-session-option-codec'
import type { ClaudeSdkControl } from '../claude/claude-sdk-connection'
import { claudeFastModeSupport } from '../claude/structured/launch/claude-structured-catalog-listing'
import { claudeModelCatalogResult } from './claude-model-catalog-result'
import {
  listedModels,
  matchListedModel,
  type ListedModel
} from '../claude/structured/launch/claude-structured-model-catalog'

const EFFORTS: readonly EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']
const FAST_MODE_STATES: readonly AgentSessionFastModeState[] = ['off', 'cooldown', 'on']

/** A pick the chat cannot take; nothing changed in the running Claude. */
export class ClaudeOptionRejectedError extends Error {}

type Picks = { model?: string; effort?: EffortLevel; fastMode?: boolean }

type OptionPick =
  | { key: 'model'; value: string }
  | { key: 'effort'; value: EffortLevel }
  | { key: 'fastMode'; value: boolean }

function parsePick(key: string, value: string): OptionPick {
  if (key === 'model') {
    if (!value.trim()) {
      throw new ClaudeOptionRejectedError('Pick a model for Claude.')
    }
    return { key, value }
  }
  if (key === 'effort') {
    const effort = EFFORTS.find((level) => level === value)
    if (!effort) {
      throw new ClaudeOptionRejectedError(AGENT_SESSION_FAILURE_COPY.claudeEffortInvalid)
    }
    return { key, value: effort }
  }
  if (key === 'fastMode') {
    const fastMode = decodeStructuredAgentSessionOptionValue('fastMode', value)
    if (typeof fastMode !== 'boolean') {
      throw new ClaudeOptionRejectedError('Claude fast mode must be true or false.')
    }
    return { key, value: fastMode }
  }
  throw new ClaudeOptionRejectedError(`Claude has no session option named ${key}.`)
}

function applyLive(control: ClaudeSdkControl, pick: OptionPick): Promise<void> {
  if (pick.key === 'model') {
    return control.setModel(pick.value)
  }
  return pick.key === 'effort'
    ? control.applyFlagSettings({ effortLevel: pick.value })
    : control.applyFlagSettings({ fastMode: pick.value })
}

/** A Claude chat's model, effort and Fast picks, and the models its account lists. */
export class ClaudeSessionOptions {
  private picks: Picks = {}
  private reportedModel: string | undefined
  private reportedPermissionMode: string | undefined
  private fastModeState: AgentSessionFastModeState | undefined
  private listing: {
    models: ListedModel[]
    fetchedAt: number
    origin: 'live-session' | 'probe'
  } | null = null

  /** `saved` is what `values()` returned in an earlier run; a value no longer valid is dropped. */
  constructor(
    private readonly now: () => number,
    saved: Record<string, string> = {}
  ) {
    for (const [key, value] of Object.entries(saved)) {
      try {
        const pick = parsePick(key, value)
        this.picks = { ...this.picks, [pick.key]: pick.value }
      } catch {
        // Why skipped: a pick from another version must not stop the chat from opening.
      }
    }
  }

  /** What a Claude that has not started yet launches with. */
  launchOptions(): Pick<Options, 'model' | 'effort' | 'settings'> {
    return {
      ...(this.picks.model ? { model: this.picks.model } : {}),
      ...(this.picks.effort ? { effort: this.picks.effort } : {}),
      ...(this.picks.fastMode !== undefined ? { settings: { fastMode: this.picks.fastMode } } : {})
    }
  }

  /** Applies a pick to the running Claude, or keeps it for launch; refuses before changing anything. */
  async set(
    control: ClaudeSdkControl | null,
    key: string,
    value: string
  ): Promise<Record<string, string>> {
    const pick = parsePick(key, value)
    if (control) {
      try {
        await applyLive(control, pick)
      } catch (error) {
        throw new ClaudeOptionRejectedError(error instanceof Error ? error.message : String(error))
      }
    }
    this.picks = { ...this.picks, [pick.key]: pick.value }
    if (pick.key === 'model') {
      this.reportedModel = undefined
    }
    return this.values()
  }

  values(): Record<string, string> {
    return {
      ...(this.picks.model ? { model: this.picks.model } : {}),
      ...(this.picks.effort ? { effort: this.picks.effort } : {}),
      ...(this.picks.fastMode !== undefined ? { fastMode: String(this.picks.fastMode) } : {})
    }
  }

  observeInit(init: { model: string; permissionMode: string }): void {
    this.reportedModel = init.model
    this.reportedPermissionMode = init.permissionMode
  }

  /** Claude restates whether Fast can serve on its init and result frames. */
  observeFastModeState(frame: { fast_mode_state?: unknown }): void {
    const state = FAST_MODE_STATES.find((entry) => entry === frame.fast_mode_state)
    if (state) {
      this.fastModeState = state
    }
  }

  async refreshListing(control: ClaudeSdkControl): Promise<void> {
    const models: ModelInfo[] = await control.supportedModels()
    this.listing = {
      models: listedModels({ models }),
      fetchedAt: this.now(),
      origin: 'live-session'
    }
  }

  get hasListing(): boolean {
    return this.listing !== null
  }

  /** The account's listing, until the chat's own Claude lists its models. */
  seedListing(models: ModelInfo[], fetchedAt: number): void {
    this.listing ??= { models: listedModels({ models }), fetchedAt, origin: 'probe' }
  }

  catalog(): AgentSessionModelCatalogResult {
    return this.listing
      ? claudeModelCatalogResult(this.listing.origin, this.listing.models, this.listing.fetchedAt)
      : { origin: 'unknown' }
  }

  read(): Omit<AgentSessionOptionsResult, 'sessionNeverStarted'> {
    const models = this.listing?.models ?? []
    const reported = this.reportedModel
      ? (matchListedModel(models, this.reportedModel)?.id ?? this.reportedModel)
      : undefined
    const model = this.picks.model ?? reported
    const fastModeSupport = claudeFastModeSupport(models)
    return {
      models,
      ...(this.listing
        ? { listedModelIds: models.map((row) => row.id) }
        : { modelsKnown: false as const }),
      ...(fastModeSupport ? { fastModeSupport } : {}),
      acceptsImages: true,
      current: {
        ...(model ? { model } : {}),
        ...(this.picks.effort ? { effort: this.picks.effort } : {}),
        ...(this.picks.fastMode !== undefined ? { fastMode: this.picks.fastMode } : {}),
        ...(this.fastModeState ? { fastModeState: this.fastModeState } : {}),
        ...(this.reportedPermissionMode
          ? { reportedPermissionMode: this.reportedPermissionMode }
          : {}),
        confirmed: !this.picks.model && reported ? ['model'] : []
      }
    }
  }
}

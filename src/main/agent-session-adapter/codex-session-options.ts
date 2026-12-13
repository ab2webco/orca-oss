import type {
  AgentSessionModelCatalogResult,
  AgentSessionOptionChoice
} from '../../shared/agent-session/agent-session-wire'
import type { AgentSessionModelOption } from '../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { AgentSessionOptionsResult } from '../../shared/agent-session/options/protocol/agent-session-options-result'
import type { CodexAppServerConnection } from '../codex/app-server/codex-app-server-connection-types'

const MODEL_PAGE_LIMIT = 100
const MAX_MODEL_PAGES = 20

/** A pick the chat cannot take; nothing changed in the running Codex. */
export class CodexOptionRejectedError extends Error {}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

// Why upstream's words: the picker shows the labels upstream's Codex chat shows.
function effortLabel(value: string): string {
  return value === 'xhigh'
    ? 'Extra high'
    : value === 'minimal'
      ? 'Minimal'
      : `${value.charAt(0).toUpperCase()}${value.slice(1)}`
}

function effortChoice(value: unknown): AgentSessionOptionChoice | null {
  const row = record(value)
  const effort = text(row?.reasoningEffort)
  if (!effort) {
    return null
  }
  const description = text(row?.description)
  return { value: effort, label: effortLabel(effort), ...(description ? { description } : {}) }
}

/** One `model/list` row as a picker model, the way upstream's Codex catalog reads it. */
export function codexModelOption(value: unknown): AgentSessionModelOption | null {
  const row = record(value)
  if (!row) {
    return null
  }
  const id = text(row.model) ?? text(row.id)
  const label = text(row.displayName) ?? id
  if (!id || !label || row.hidden === true) {
    return null
  }
  const description = text(row.description)
  const defaultEffort = text(row.defaultReasoningEffort)
  const listed = Array.isArray(row.supportedReasoningEfforts) ? row.supportedReasoningEfforts : null
  const efforts = (listed ?? [])
    .map(effortChoice)
    .filter((choice): choice is AgentSessionOptionChoice => choice !== null)
  return {
    id,
    label,
    ...(description ? { description } : {}),
    isDefault: row.isDefault === true,
    ...(defaultEffort ? { defaultEffort } : {}),
    declaredDefaultEffort: defaultEffort ?? null,
    efforts,
    ...(!listed || efforts.length !== listed.length ? { effortsKnown: false as const } : {})
  }
}

export async function listCodexModels(
  connection: Pick<CodexAppServerConnection, 'request'>
): Promise<AgentSessionModelOption[]> {
  const models: AgentSessionModelOption[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_MODEL_PAGES; page += 1) {
    const reply = record(
      await connection.request('model/list', {
        limit: MODEL_PAGE_LIMIT,
        includeHidden: false,
        ...(cursor ? { cursor } : {})
      })
    )
    const rows = Array.isArray(reply?.data) ? reply.data : []
    models.push(
      ...rows.map(codexModelOption).filter((m): m is AgentSessionModelOption => m !== null)
    )
    cursor = text(reply?.nextCursor)
    if (!cursor) {
      break
    }
  }
  return models
}

type Picks = { model?: string; effort?: string }

/** A Codex chat's model and effort: what Codex reports, the person's picks, and the account's models. */
export class CodexSessionOptions {
  private picks: Picks = {}
  private reported: { model?: string; effort?: string | null } = {}
  private listing: { models: AgentSessionModelOption[]; fetchedAt: number } | null = null

  constructor(private readonly now: () => number) {}

  /** The thread's settings as Codex reported them at open or in `thread/settings/updated`. */
  observeReported(model: unknown, effort: unknown): void {
    this.reported = {
      ...(text(model) ? { model: text(model)! } : {}),
      ...(effort === null || text(effort) ? { effort: text(effort) } : {})
    }
  }

  reportedSettings(): { model?: string; effort?: string | null } {
    return { ...this.reported }
  }

  async refreshListing(connection: Pick<CodexAppServerConnection, 'request'>): Promise<void> {
    this.listing = { models: await listCodexModels(connection), fetchedAt: this.now() }
  }

  /** Validates a pick against the listing; the chat applies it to its next turn. */
  set(key: string, value: string): Record<string, string> {
    if (key === 'model') {
      if (!value.trim()) {
        throw new CodexOptionRejectedError('Pick a model for Codex.')
      }
      const efforts = this.modelRow(value)?.efforts
      const keepsEffort = !this.picks.effort || !efforts?.length
      this.picks = {
        model: value,
        ...(keepsEffort || efforts!.some((e) => e.value === this.picks.effort)
          ? { effort: this.picks.effort }
          : {})
      }
    } else if (key === 'effort') {
      const efforts = this.modelRow(this.currentModel())?.efforts
      if (efforts?.length && !efforts.some((choice) => choice.value === value)) {
        throw new CodexOptionRejectedError(
          `This model does not offer ${effortLabel(value)} effort.`
        )
      }
      this.picks = { ...this.picks, effort: value }
    } else {
      throw new CodexOptionRejectedError(`Codex has no session option named ${key}.`)
    }
    return this.values()
  }

  /** What the next `turn/start` carries: the picks, else what the thread runs. */
  turnOptions(): { model?: string; effort?: string } {
    return {
      ...(this.picks.model ? { model: this.picks.model } : {}),
      ...(this.picks.effort ? { effort: this.picks.effort } : {})
    }
  }

  /** The model and effort a turn actually ran with; Codex keeps them for the thread. */
  applied(options: { model?: string; effort?: string }): void {
    this.observeReported(
      options.model ?? this.reported.model,
      options.effort ?? this.reported.effort
    )
  }

  values(): Record<string, string> {
    return {
      ...(this.picks.model ? { model: this.picks.model } : {}),
      ...(this.picks.effort ? { effort: this.picks.effort } : {})
    }
  }

  private currentModel(): string | undefined {
    return this.picks.model ?? this.reported.model
  }

  private modelRow(id: string | undefined): AgentSessionModelOption | undefined {
    return id ? this.listing?.models.find((row) => row.id === id) : undefined
  }

  catalog(): AgentSessionModelCatalogResult {
    return this.listing
      ? { origin: 'live-session', models: this.listing.models, fetchedAt: this.listing.fetchedAt }
      : { origin: 'unknown' }
  }

  read(): Omit<AgentSessionOptionsResult, 'sessionNeverStarted'> {
    const models = this.listing?.models ?? []
    const model = this.currentModel()
    const effort = this.picks.effort ?? this.reported.effort ?? undefined
    const confirmed = [
      ...(!this.picks.model && this.reported.model ? ['model'] : []),
      ...(!this.picks.effort && this.reported.effort ? ['effort'] : [])
    ]
    return {
      models,
      ...(this.listing
        ? { listedModelIds: models.map((row) => row.id) }
        : { modelsKnown: false as const }),
      acceptsImages: true,
      canSwitchAccount: true,
      current: {
        ...(model ? { model } : {}),
        ...(effort ? { effort } : {}),
        confirmed
      }
    }
  }
}

/** The options a Codex chat reports: the listing's, its permission mode, and `/compact`. */
export function codexSessionOptionsResult(
  read: Omit<AgentSessionOptionsResult, 'sessionNeverStarted'>,
  permissionMode: string,
  neverStarted: boolean
): AgentSessionOptionsResult {
  return {
    ...read,
    current: { ...read.current, permissionMode },
    conversationCommands: ['compact'],
    sessionNeverStarted: neverStarted
  }
}

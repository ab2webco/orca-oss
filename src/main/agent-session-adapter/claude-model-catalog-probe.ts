import { homedir } from 'node:os'
import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk'
import type { AgentSessionModelCatalogResult } from '../../shared/agent-session/agent-session-wire'
import {
  openClaudeSdkConnection,
  type ClaudeSdkConnection,
  type ClaudeSdkConnectionLaunch
} from '../claude/claude-sdk-connection'
import { listedModels } from '../claude/structured/launch/claude-structured-model-catalog'
import { claudeModelCatalogResult } from './claude-model-catalog-result'
import {
  resolveClaudeStructuredLaunch,
  whenAgentSessionAdapterServicesAttach
} from './claude-structured-launch'

/** Upstream's picker waits this long for a first listing before it keeps its seed. */
export const CLAUDE_MODEL_CATALOG_WAIT_MS = 30_000

export type ClaudeModelCatalogRead = {
  waitForListing?: boolean
  savedOnly?: boolean
  relist?: true
}

type Listing = { models: ModelInfo[]; fetchedAt: number }

export type ClaudeModelCatalogProbeDeps = {
  /** The selected account's launch; it names the config dir the listing belongs to. */
  resolveLaunch: () => Promise<ClaudeSdkConnectionLaunch>
  open: (launch: ClaudeSdkConnectionLaunch) => Promise<ClaudeSdkConnection>
  now: () => number
  waitMs: number
  probeTimeoutMs: number
}

const defaultDeps: ClaudeModelCatalogProbeDeps = {
  // Why the home folder: no chat runs yet, and a listing names no workspace's own models.
  resolveLaunch: () => resolveClaudeStructuredLaunch({ path: homedir(), repoId: '' }),
  open: (launch) => openClaudeSdkConnection(launch, { onMessage: () => {} }),
  now: Date.now,
  waitMs: CLAUDE_MODEL_CATALOG_WAIT_MS,
  probeTimeoutMs: 60_000
}

function accountKey(launch: ClaudeSdkConnectionLaunch): string {
  return launch.env.CLAUDE_CONFIG_DIR ?? ''
}

/**
 * The selected account's models before any chat runs, as upstream reads them at launch: Claude is
 * started without a message, asked for its model list, and closed, so no turn is spent. One
 * listing per account config dir; a failed listing keeps the picker's seed.
 */
export class ClaudeModelCatalogProbe {
  private readonly listings = new Map<string, Listing>()
  private readonly running = new Map<string, Promise<Listing | null>>()

  constructor(private readonly deps: ClaudeModelCatalogProbeDeps = defaultDeps) {}

  /** Lists the selected account's models in the background, as the app starts. */
  warm(): void {
    void this.read({}).catch(() => undefined)
  }

  async read(request: ClaudeModelCatalogRead): Promise<AgentSessionModelCatalogResult> {
    const launch = await this.deps.resolveLaunch().catch(() => null)
    if (!launch) {
      return { origin: 'unknown' }
    }
    const key = accountKey(launch)
    const saved = this.listings.get(key)
    if (request.savedOnly || (saved && !request.relist)) {
      return saved ? this.answer(saved) : { origin: 'unknown' }
    }
    const listing = this.list(key, launch)
    if (!request.waitForListing) {
      return saved ? this.answer(saved) : { origin: 'unknown', listingInProgress: true }
    }
    let timer: NodeJS.Timeout | undefined
    const expired = new Promise<'expired'>((resolve) => {
      timer = setTimeout(() => resolve('expired'), this.deps.waitMs)
    })
    const landed = await Promise.race([listing, expired])
    clearTimeout(timer)
    if (landed === 'expired') {
      return saved
        ? this.answer(saved)
        : { origin: 'unknown', listingInProgress: true, waitExpired: true }
    }
    const current = landed ?? saved
    return current ? this.answer(current) : { origin: 'unknown' }
  }

  /** The selected account's last listing, without starting Claude; null before one landed. */
  async savedListing(): Promise<Listing | null> {
    const launch = await this.deps.resolveLaunch().catch(() => null)
    return launch ? (this.listings.get(accountKey(launch)) ?? null) : null
  }

  private answer(listing: Listing): AgentSessionModelCatalogResult {
    return claudeModelCatalogResult('probe', listedModels(listing), listing.fetchedAt)
  }

  private list(key: string, launch: ClaudeSdkConnectionLaunch): Promise<Listing | null> {
    const running = this.running.get(key)
    if (running) {
      return running
    }
    const listing = this.probe(launch)
      .then((models) => {
        const next = { models, fetchedAt: this.deps.now() }
        this.listings.set(key, next)
        return next
      })
      .catch(() => null)
      .finally(() => this.running.delete(key))
    this.running.set(key, listing)
    return listing
  }

  private async probe(launch: ClaudeSdkConnectionLaunch): Promise<ModelInfo[]> {
    const connection = await this.deps.open(launch)
    let timer: NodeJS.Timeout | undefined
    try {
      // Why a limit: a CLI that never answers would otherwise keep its process open for good.
      const models = await Promise.race([
        connection.control.supportedModels(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Claude did not list its models in time')),
            this.deps.probeTimeoutMs
          )
        })
      ])
      if (models.length === 0) {
        throw new Error('Claude listed no models')
      }
      return models
    } finally {
      clearTimeout(timer)
      await connection.close()
    }
  }
}

export const claudeModelCatalogProbe = new ClaudeModelCatalogProbe()

// Why at attach: upstream reads the catalog at launch, so the first picker already lists the models.
whenAgentSessionAdapterServicesAttach(() => claudeModelCatalogProbe.warm())

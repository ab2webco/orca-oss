import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it, vi } from 'vitest'
import type {
  ClaudeSdkConnection,
  ClaudeSdkConnectionLaunch
} from '../claude/claude-sdk-connection'
import {
  ClaudeModelCatalogProbe,
  type ClaudeModelCatalogProbeDeps
} from './claude-model-catalog-probe'

const MODELS: ModelInfo[] = [
  {
    value: 'default',
    displayName: 'Default (recommended)',
    description: 'Opus',
    resolvedModel: 'claude-opus-5-5'
  },
  {
    value: 'opus',
    displayName: 'Opus',
    description: 'Opus',
    resolvedModel: 'claude-opus-5-5',
    supportsEffort: true,
    supportedEffortLevels: ['low', 'high'],
    supportsFastMode: true
  },
  {
    value: 'fable',
    displayName: 'Fable',
    description: 'Fable',
    resolvedModel: 'claude-fable-5-2',
    supportsFastMode: true
  },
  {
    value: 'haiku',
    displayName: 'Haiku',
    description: 'Haiku',
    resolvedModel: 'claude-haiku-5-5',
    supportsFastMode: false
  }
]

function launchFor(configDir: string): ClaudeSdkConnectionLaunch {
  return {
    cwd: '/home/me',
    env: { CLAUDE_CONFIG_DIR: configDir },
    pathToClaudeCodeExecutable: '/usr/bin/claude'
  }
}

function setup(overrides: Partial<ClaudeModelCatalogProbeDeps> = {}) {
  let configDir = '/accounts/a'
  const closes = vi.fn(async () => ({ kind: 'closed' as const }))
  const supportedModels = vi.fn(async () => MODELS)
  const open = vi.fn(
    async () => ({ control: { supportedModels }, close: closes }) as unknown as ClaudeSdkConnection
  )
  const probe = new ClaudeModelCatalogProbe({
    resolveLaunch: async () => launchFor(configDir),
    open,
    now: () => 77,
    waitMs: 1_000,
    probeTimeoutMs: 5_000,
    ...overrides
  })
  return {
    probe,
    open,
    closes,
    supportedModels,
    switchAccount: (dir: string) => {
      configDir = dir
    }
  }
}

describe('ClaudeModelCatalogProbe', () => {
  it("lists the account's versioned models, with Fast where they have it, before any chat runs", async () => {
    const { probe, open, closes } = setup()

    const answer = await probe.read({ waitForListing: true })

    expect(answer).toMatchObject({
      origin: 'probe',
      fetchedAt: 77,
      fastModeSupport: { supported: true }
    })
    const rows = answer.origin === 'unknown' ? [] : answer.models
    const versioned = rows.filter((row) => row.id.startsWith('claude-'))
    expect(versioned.map((row) => [row.id, row.supportsFastMode])).toEqual([
      ['claude-opus-5-5', true],
      ['claude-fable-5-2', true],
      ['claude-haiku-5-5', false]
    ])
    expect(rows.find((row) => row.id === 'claude-opus-5-5')?.isDefault).toBe(true)
    expect(open).toHaveBeenCalledTimes(1)
    expect(closes).toHaveBeenCalledTimes(1)
  })

  it('answers in progress without waiting, then serves the saved listing without listing again', async () => {
    const { probe, open } = setup()

    await expect(probe.read({})).resolves.toEqual({ origin: 'unknown', listingInProgress: true })
    await vi.waitFor(async () =>
      expect((await probe.read({ savedOnly: true })).origin).toBe('probe')
    )
    await expect(probe.read({})).resolves.toMatchObject({ origin: 'probe' })
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('starts one listing for reads that arrive together', async () => {
    const { probe, open } = setup()
    await Promise.all([
      probe.read({ waitForListing: true }),
      probe.read({ waitForListing: true }),
      probe.read({})
    ])
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('never starts a listing for a saved-only read', async () => {
    const { probe, open } = setup()
    await expect(probe.read({ savedOnly: true })).resolves.toEqual({ origin: 'unknown' })
    expect(open).not.toHaveBeenCalled()
  })

  it('lists again for another account and when asked to relist', async () => {
    const { probe, open, switchAccount } = setup()
    await probe.read({ waitForListing: true })
    switchAccount('/accounts/b')
    await probe.read({ waitForListing: true })
    await probe.read({ waitForListing: true, relist: true })
    expect(open).toHaveBeenCalledTimes(3)
  })

  it('keeps the seed when Claude cannot start or lists nothing, and tries again on the next read', async () => {
    const refusingOpen = vi.fn(async (): Promise<ClaudeSdkConnection> => {
      throw new Error('Claude Code was not found on PATH')
    })
    const failing = setup({ open: refusingOpen })
    await expect(failing.probe.read({ waitForListing: true })).resolves.toEqual({
      origin: 'unknown'
    })
    await failing.probe.read({ waitForListing: true })
    expect(refusingOpen).toHaveBeenCalledTimes(2)

    const empty = setup()
    empty.supportedModels.mockResolvedValue([])
    await expect(empty.probe.read({ waitForListing: true })).resolves.toEqual({ origin: 'unknown' })
    expect(empty.closes).toHaveBeenCalledTimes(1)
  })

  it('answers unknown when no launch can be resolved, without opening Claude', async () => {
    const { probe, open } = setup({
      resolveLaunch: async () => {
        throw new Error('Structured chats are not ready yet')
      }
    })
    await expect(probe.read({ waitForListing: true })).resolves.toEqual({ origin: 'unknown' })
    expect(open).not.toHaveBeenCalled()
  })

  it('says the wait expired while the listing still runs', async () => {
    vi.useFakeTimers()
    try {
      const { probe, supportedModels } = setup()
      supportedModels.mockReturnValue(new Promise(() => {}))
      const answer = probe.read({ waitForListing: true })
      await vi.advanceTimersByTimeAsync(1_000)
      await expect(answer).resolves.toEqual({
        origin: 'unknown',
        listingInProgress: true,
        waitExpired: true
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('closes a Claude that never lists its models, and lists again on the next read', async () => {
    vi.useFakeTimers()
    try {
      const { probe, supportedModels, closes, open } = setup()
      supportedModels.mockReturnValueOnce(new Promise(() => {}))
      const first = probe.read({ waitForListing: true })
      await vi.advanceTimersByTimeAsync(1_000)
      await expect(first).resolves.toMatchObject({ waitExpired: true })
      await vi.advanceTimersByTimeAsync(4_000)
      expect(closes).toHaveBeenCalledTimes(1)
      await expect(probe.read({ waitForListing: true })).resolves.toMatchObject({ origin: 'probe' })
      expect(open).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

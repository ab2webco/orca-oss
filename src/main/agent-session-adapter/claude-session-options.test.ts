import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it, vi } from 'vitest'
import type { ClaudeSdkControl } from '../claude/claude-sdk-connection'
import { ClaudeOptionRejectedError, ClaudeSessionOptions } from './claude-session-options'

const MODELS: ModelInfo[] = [
  {
    value: 'default',
    displayName: 'Default (recommended)',
    description: 'Sonnet',
    resolvedModel: 'claude-sonnet-5'
  },
  {
    value: 'opus',
    displayName: 'Opus',
    description: 'Opus',
    resolvedModel: 'claude-opus-5-5',
    supportsEffort: true,
    supportedEffortLevels: ['low', 'high', 'max'],
    supportsFastMode: true
  }
]

function control(overrides: Partial<Record<keyof ClaudeSdkControl, unknown>> = {}) {
  return {
    setModel: vi.fn(async () => undefined),
    applyFlagSettings: vi.fn(async () => undefined),
    supportedModels: vi.fn(async () => MODELS),
    ...overrides
  } as unknown as ClaudeSdkControl & {
    setModel: ReturnType<typeof vi.fn>
    applyFlagSettings: ReturnType<typeof vi.fn>
  }
}

describe('ClaudeSessionOptions', () => {
  it('keeps picks made before Claude starts for its launch', async () => {
    const options = new ClaudeSessionOptions(() => 1)
    await options.set(null, 'model', 'claude-opus-5-5')
    await options.set(null, 'effort', 'high')
    const values = await options.set(null, 'fastMode', 'true')

    expect(values).toEqual({ model: 'claude-opus-5-5', effort: 'high', fastMode: 'true' })
    expect(options.launchOptions()).toEqual({
      model: 'claude-opus-5-5',
      effort: 'high',
      settings: { fastMode: true }
    })
  })

  it("applies each pick to a running Claude through the SDK's own controls", async () => {
    const options = new ClaudeSessionOptions(() => 1)
    const live = control()
    await options.set(live, 'model', 'claude-opus-5-5')
    await options.set(live, 'effort', 'max')
    await options.set(live, 'fastMode', 'false')

    expect(live.setModel).toHaveBeenCalledWith('claude-opus-5-5')
    expect(live.applyFlagSettings).toHaveBeenNthCalledWith(1, { effortLevel: 'max' })
    expect(live.applyFlagSettings).toHaveBeenNthCalledWith(2, { fastMode: false })
  })

  it.each([
    ['permissionMode', 'plan'],
    ['effort', 'ultracode'],
    ['fastMode', 'yes'],
    ['model', ' ']
  ])('refuses %s=%s without touching Claude or the picks', async (key, value) => {
    const options = new ClaudeSessionOptions(() => 1)
    const live = control()
    await expect(options.set(live, key, value)).rejects.toBeInstanceOf(ClaudeOptionRejectedError)
    expect(live.setModel).not.toHaveBeenCalled()
    expect(live.applyFlagSettings).not.toHaveBeenCalled()
    expect(options.values()).toEqual({})
  })

  it("keeps the earlier pick when Claude refuses the change, and says Claude's reason", async () => {
    const options = new ClaudeSessionOptions(() => 1)
    await options.set(null, 'model', 'claude-sonnet-5')
    const refusing = control({
      setModel: vi.fn(async () => {
        throw new Error('model not available on this plan')
      })
    })

    await expect(options.set(refusing, 'model', 'claude-opus-5-5')).rejects.toThrow(
      'model not available on this plan'
    )
    expect(options.values()).toEqual({ model: 'claude-sonnet-5' })
  })

  it("reads the account's listing and the model Claude reported until the person picks one", async () => {
    const options = new ClaudeSessionOptions(() => 42)
    expect(options.read()).toMatchObject({ models: [], modelsKnown: false })
    expect(options.catalog()).toEqual({ origin: 'unknown' })

    await options.refreshListing(control())
    options.observeInit({ model: 'default', permissionMode: 'default' })
    const read = options.read()

    // Upstream's listing keeps the alias Claude was asked for as its own row after the versioned ones.
    expect(read.listedModelIds).toEqual(['claude-opus-5-5', 'claude-sonnet-5', 'opus'])
    expect(read.models.find((model) => model.id === 'claude-sonnet-5')?.isDefault).toBe(true)
    expect(read.models.find((model) => model.id === 'claude-opus-5-5')?.efforts).toEqual([
      { value: 'low', label: 'Low' },
      { value: 'high', label: 'High' },
      { value: 'max', label: 'Max' }
    ])
    expect(read.current).toEqual({
      model: 'claude-sonnet-5',
      reportedPermissionMode: 'default',
      confirmed: ['model']
    })
    expect(options.catalog()).toMatchObject({
      origin: 'live-session',
      fetchedAt: 42,
      fastModeSupport: { supported: true }
    })
    const catalog = options.catalog()
    const rows = catalog.origin === 'unknown' ? [] : catalog.models
    expect(rows.find((model) => model.id === 'claude-opus-5-5')?.supportsFastMode).toBe(true)
    expect(rows.find((model) => model.id === 'claude-sonnet-5')).not.toHaveProperty(
      'supportsFastMode'
    )
    expect(options.read().fastModeSupport).toEqual({ supported: true })

    await options.set(null, 'model', 'claude-opus-5-5')
    expect(options.read().current).toMatchObject({ model: 'claude-opus-5-5', confirmed: [] })
  })
})

// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NativeChatPaneStatusLine } from '../../../../shared/native-chat-pane-status-line'
import { createNativeChatPtySessionOptions } from './native-chat-pty-session-options'
import {
  STATUS_LINE_PICK_GRACE_MS,
  useClaudeStatusLineSessionOptions,
  withoutValuesContradictingPendingPicks
} from './use-claude-status-line-session-options'

let line: NativeChatPaneStatusLine | null = null
vi.mock('./native-chat-pane-status-line-store', () => ({
  useNativeChatPaneStatusLine: () => line
}))

function statusLine(
  model: string | null,
  effort: string | null,
  updatedAt = 1
): NativeChatPaneStatusLine {
  return {
    paneKey: 'tab-1:leaf-1',
    accountId: null,
    contextPercent: 12,
    fiveHourPercent: 10,
    sevenDayPercent: 78,
    model,
    effort,
    updatedAt
  }
}

// A lead pane hours in: the startup frame is gone, so nothing parsed a model from the screen.
function paneWithoutStartupFrame(scopeKey: string) {
  return createNativeChatPtySessionOptions({
    agent: 'claude',
    scopeKey,
    mode: 'live',
    dispatchCommand: vi.fn()
  })!
}

const readModels = () => undefined

describe('useClaudeStatusLineSessionOptions', () => {
  beforeEach(() => {
    line = null
  })

  it('names the current model and its effort from the status line once the startup frame is gone', () => {
    const surface = paneWithoutStartupFrame('pty-status-1')
    const model = () => surface.getSnapshot().find((one) => one.id === 'model')
    expect(model()?.kind).not.toHaveProperty('currentValue')

    line = statusLine('Opus 5.5', 'xhigh')
    renderHook(() =>
      useClaudeStatusLineSessionOptions({
        agent: 'claude',
        paneKey: 'tab-1:leaf-1',
        surface,
        readModels
      })
    )

    expect(model()).toMatchObject({
      valueSource: 'reported',
      kind: { type: 'select', currentValue: 'opus' }
    })
    expect(surface.getSnapshot().find((one) => one.id === 'effort')).toMatchObject({
      valueSource: 'reported',
      kind: { type: 'select', currentValue: 'xhigh' }
    })
  })

  it('keeps a pick through a line drawn just before it, then takes a later line that contradicts it', async () => {
    const surface = createNativeChatPtySessionOptions({
      agent: 'claude',
      scopeKey: 'pty-status-3',
      mode: 'live',
      dispatchCommand: vi.fn().mockResolvedValue({ outcome: 'dispatched' })
    })!
    line = statusLine('Opus 5.5', 'high', Date.now())
    const { rerender } = renderHook(() =>
      useClaudeStatusLineSessionOptions({
        agent: 'claude',
        paneKey: 'tab-1:leaf-1',
        surface,
        readModels
      })
    )
    await act(() => surface.setOption('model', 'sonnet'))
    const model = () => surface.getSnapshot().find((one) => one.id === 'model')
    expect(model()).toMatchObject({ valueSource: 'dispatched', kind: { currentValue: 'sonnet' } })

    // Drawn before Claude saw /model, delivered right after it: the pick stays.
    line = statusLine('Opus 5.5', 'high', Date.now() + 100)
    rerender()
    expect(model()).toMatchObject({ valueSource: 'dispatched', kind: { currentValue: 'sonnet' } })

    // The owner declined Claude's switch prompt; the next line is Claude's answer.
    line = statusLine('Opus 5.5', 'high', Date.now() + STATUS_LINE_PICK_GRACE_MS + 1000)
    rerender()
    expect(model()).toMatchObject({ valueSource: 'reported', kind: { currentValue: 'opus' } })
  })

  it('leaves other agents and lines without a model alone', () => {
    const surface = paneWithoutStartupFrame('pty-status-2')
    const before = surface.getSnapshot()
    line = statusLine(null, 'high')
    renderHook(() =>
      useClaudeStatusLineSessionOptions({ agent: 'claude', paneKey: 'p', surface, readModels })
    )
    line = statusLine('Opus 5.5', 'high')
    renderHook(() =>
      useClaudeStatusLineSessionOptions({ agent: 'codex', paneKey: 'p', surface, readModels })
    )
    expect(surface.getSnapshot()).toBe(before)
  })
})

describe('withoutValuesContradictingPendingPicks', () => {
  const pending = (id: string, currentValue: string) => ({
    id,
    label: id,
    settable: true,
    kind: { type: 'select' as const, currentValue, choices: [] },
    valueSource: 'dispatched' as const
  })

  const inGrace = () => true

  it('lets a line past the grace window overrule a pick Claude never took', () => {
    expect(
      withoutValuesContradictingPendingPicks(
        { model: 'sonnet' },
        [pending('model', 'opus')],
        () => false
      )
    ).toEqual({ model: 'sonnet' })
  })

  it('keeps a model pick Claude has not confirmed yet', () => {
    expect(
      withoutValuesContradictingPendingPicks(
        { model: 'sonnet' },
        [pending('model', 'opus')],
        inGrace
      )
    ).toBeNull()
  })

  it('takes the line that confirms the pick', () => {
    expect(
      withoutValuesContradictingPendingPicks(
        { model: 'opus', effort: 'high' },
        [pending('model', 'opus')],
        inGrace
      )
    ).toEqual({ model: 'opus', effort: 'high' })
  })

  it('keeps a pending effort pick but still takes the model', () => {
    expect(
      withoutValuesContradictingPendingPicks(
        { model: 'opus', effort: 'low' },
        [pending('effort', 'max')],
        inGrace
      )
    ).toEqual({ model: 'opus' })
  })
})

import { describe, expect, it } from 'vitest'
import {
  isWindowlessClaudeStatusLine,
  parseClaudeStatusLineBody
} from './claude-statusline-rate-limits'

function formBody(payload: unknown, configDir?: string): Record<string, string> {
  return {
    payload: JSON.stringify(payload),
    ...(configDir !== undefined ? { configDir } : {})
  }
}

describe('parseClaudeStatusLineBody', () => {
  it('extracts both windows and the session config dir', () => {
    const parsed = parseClaudeStatusLineBody(
      formBody(
        {
          rate_limits: {
            five_hour: { used_percentage: 23.5, resets_at: 1738425600 },
            seven_day: { used_percentage: 41.2, resets_at: 1712059200 }
          }
        },
        '/home/dev/.config/managed-claude'
      )
    )
    expect(parsed).toEqual({
      configDir: '/home/dev/.config/managed-claude',
      fiveHour: { used_percentage: 23.5, resets_at: 1738425600 },
      sevenDay: { used_percentage: 41.2, resets_at: 1712059200 },
      model: null,
      effort: null,
      paneKey: null
    })
  })

  it('extracts the effort level the session runs at', () => {
    const parsed = parseClaudeStatusLineBody(
      formBody({ rate_limits: { five_hour: { used_percentage: 1 } }, effort: { level: 'high' } })
    )
    expect(parsed?.effort).toBe('high')
    const missing = parseClaudeStatusLineBody(
      formBody({ rate_limits: { five_hour: { used_percentage: 1 } }, effort: 'high' })
    )
    expect(missing?.effort).toBeNull()
  })

  it('extracts fast mode only when the CLI states it', () => {
    const on = parseClaudeStatusLineBody(
      formBody({ rate_limits: { five_hour: { used_percentage: 1 } }, fast_mode: true })
    )
    expect(on?.fastMode).toBe(true)
    const missing = parseClaudeStatusLineBody(
      formBody({ rate_limits: { five_hour: { used_percentage: 1 } }, fast_mode: 'yes' })
    )
    expect(missing).not.toHaveProperty('fastMode')
  })

  it('extracts the active model label, preferring display_name over id', () => {
    const withDisplayName = parseClaudeStatusLineBody(
      formBody({
        model: { id: 'claude-opus-4-8', display_name: 'Opus 4.8' },
        rate_limits: { five_hour: { used_percentage: 10 } }
      })
    )
    expect(withDisplayName?.model).toBe('Opus 4.8')

    const idOnly = parseClaudeStatusLineBody(
      formBody({
        model: { id: 'claude-sonnet-5' },
        rate_limits: { five_hour: { used_percentage: 10 } }
      })
    )
    expect(idOnly?.model).toBe('claude-sonnet-5')

    const noModel = parseClaudeStatusLineBody(
      formBody({ rate_limits: { five_hour: { used_percentage: 10 } } })
    )
    expect(noModel?.model).toBeNull()
  })

  // Why (ORCA-1687): the chat footer shows the context the running Claude itself reports.
  it('keeps the context window share the session reported, and omits it when absent', () => {
    const withContext = parseClaudeStatusLineBody(
      formBody({
        context_window: { used_percentage: 35.4, context_window_size: 200000 },
        rate_limits: { five_hour: { used_percentage: 10 } }
      })
    )
    expect(withContext?.contextPercent).toBe(35.4)

    const malformed = parseClaudeStatusLineBody(
      formBody({
        context_window: { used_percentage: 'lots' },
        rate_limits: { five_hour: { used_percentage: 10 } }
      })
    )
    expect(malformed && 'contextPercent' in malformed).toBe(false)
  })

  // Why (ORCA-907): the pane names which member's running process reported this config dir.
  it('keeps the reporting pane, and none when the script sent none', () => {
    const body = formBody({ rate_limits: { five_hour: { used_percentage: 5 } } }, '/vault/auth')
    expect(parseClaudeStatusLineBody({ ...body, paneKey: ' tab-1:leaf-2 ' })?.paneKey).toBe(
      'tab-1:leaf-2'
    )
    expect(parseClaudeStatusLineBody(body)?.paneKey).toBeNull()
  })

  it('treats a missing/empty configDir as a system-default session', () => {
    const parsed = parseClaudeStatusLineBody(
      formBody({ rate_limits: { five_hour: { used_percentage: 5 } } }, '')
    )
    expect(parsed?.configDir).toBeNull()
    expect(parsed?.fiveHour).toEqual({ used_percentage: 5, resets_at: undefined })
    expect(parsed?.sevenDay).toBeNull()
  })

  it('passes through a string resets_at so schema drift degrades gracefully', () => {
    const parsed = parseClaudeStatusLineBody(
      formBody({
        rate_limits: {
          five_hour: { used_percentage: 12, resets_at: '2026-07-20T10:00:00Z' },
          seven_day: { used_percentage: 3, resets_at: '   ' }
        }
      })
    )
    expect(parsed?.fiveHour).toEqual({ used_percentage: 12, resets_at: '2026-07-20T10:00:00Z' })
    expect(parsed?.sevenDay).toEqual({ used_percentage: 3, resets_at: undefined })
  })

  it('falls back to the OAuth-shaped utilization field so schema drift degrades gracefully', () => {
    const parsed = parseClaudeStatusLineBody(
      formBody({
        rate_limits: {
          five_hour: { utilization: 37, resets_at: 1_750_000_000 },
          seven_day: { used_percentage: 8, utilization: 99 }
        }
      })
    )
    expect(parsed?.fiveHour).toEqual({ utilization: 37, resets_at: 1_750_000_000 })
    // used_percentage wins when both are present — it is the documented statusline field.
    expect(parsed?.sevenDay).toEqual({ used_percentage: 8, resets_at: undefined })
  })

  it('parses a model-only line from before the first reply, with no usage windows', () => {
    const parsed = parseClaudeStatusLineBody(
      formBody({ model: { display_name: 'Opus 5.5' }, effort: { level: 'high' } })
    )
    expect(parsed).toMatchObject({
      model: 'Opus 5.5',
      effort: 'high',
      fiveHour: null,
      sevenDay: null
    })
    expect(isWindowlessClaudeStatusLine(parsed!)).toBe(true)
  })

  it('returns null when it has neither usage windows nor a model', () => {
    expect(
      parseClaudeStatusLineBody(formBody({ context_window: { used_percentage: 8 } }))
    ).toBeNull()
    expect(parseClaudeStatusLineBody(formBody({ rate_limits: {} }))).toBeNull()
    expect(parseClaudeStatusLineBody(formBody({ rate_limits: null }))).toBeNull()
  })

  it('rejects malformed bodies without throwing', () => {
    expect(parseClaudeStatusLineBody(null)).toBeNull()
    expect(parseClaudeStatusLineBody('raw string')).toBeNull()
    expect(parseClaudeStatusLineBody({ payload: 'not json' })).toBeNull()
    expect(parseClaudeStatusLineBody({ payload: '"just a string"' })).toBeNull()
    expect(
      parseClaudeStatusLineBody(
        formBody({ rate_limits: { five_hour: { used_percentage: 'NaN' } } })
      )
    ).toBeNull()
  })
})

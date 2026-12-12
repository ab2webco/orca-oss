import { describe, expect, it } from 'vitest'
import { nativeChatPaneStatusLineOf } from './native-chat-pane-status-line'

describe('nativeChatPaneStatusLineOf', () => {
  it('keeps the pane, account, context share and both quota windows', () => {
    expect(
      nativeChatPaneStatusLineOf(
        {
          paneKey: 'tab-1:leaf-1',
          contextPercent: 35.4,
          fiveHour: { used_percentage: 42 },
          sevenDay: { utilization: 9.6 },
          model: 'Opus 5.5',
          effort: 'xhigh',
          fastMode: true
        },
        'acct-1',
        1000
      )
    ).toEqual({
      paneKey: 'tab-1:leaf-1',
      accountId: 'acct-1',
      contextPercent: 35.4,
      fiveHourPercent: 42,
      sevenDayPercent: 9.6,
      model: 'Opus 5.5',
      effort: 'xhigh',
      fastMode: true,
      updatedAt: 1000
    })
  })

  it('reports null for each field the session left out', () => {
    expect(
      nativeChatPaneStatusLineOf(
        { paneKey: 'tab-1:leaf-1', fiveHour: null, sevenDay: null },
        null,
        5
      )
    ).toEqual({
      paneKey: 'tab-1:leaf-1',
      accountId: null,
      contextPercent: null,
      fiveHourPercent: null,
      sevenDayPercent: null,
      model: null,
      effort: null,
      fastMode: null,
      updatedAt: 5
    })
  })

  it('drops a report that names no pane, since no chat could show it', () => {
    expect(
      nativeChatPaneStatusLineOf({ paneKey: null, fiveHour: null, sevenDay: null }, null, 1)
    ).toBeNull()
  })
})

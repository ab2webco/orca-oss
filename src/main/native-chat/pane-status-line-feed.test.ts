import { describe, expect, it } from 'vitest'
import { NativeChatPaneStatusLineFeed } from './pane-status-line-feed'

function line(paneKey: string, contextPercent: number) {
  return {
    paneKey,
    accountId: null,
    contextPercent,
    fiveHourPercent: null,
    sevenDayPercent: null,
    updatedAt: 0
  }
}

describe('NativeChatPaneStatusLineFeed', () => {
  it('keeps only the newest report per pane', () => {
    const feed = new NativeChatPaneStatusLineFeed()
    feed.record(line('a', 10))
    feed.record(line('b', 20))
    feed.record(line('a', 30))
    expect(feed.snapshot().map((entry) => [entry.paneKey, entry.contextPercent])).toEqual([
      ['b', 20],
      ['a', 30]
    ])
  })

  it('forgets the least recently reported pane past its cap', () => {
    const feed = new NativeChatPaneStatusLineFeed(2)
    feed.record(line('a', 1))
    feed.record(line('b', 2))
    feed.record(line('c', 3))
    expect(feed.snapshot().map((entry) => entry.paneKey)).toEqual(['b', 'c'])
  })
})

import { describe, expect, it } from 'vitest'
import { nativeChatComposerFooterParts } from './native-chat-composer-footer'

const live = {
  paneKey: 'tab-1:leaf-1',
  accountId: 'acct-1',
  contextPercent: 35.4,
  fiveHourPercent: 42,
  sevenDayPercent: 9.6,
  updatedAt: 1
}

describe('nativeChatComposerFooterParts', () => {
  it('reads machine · folder · ctx · account · quota in that order', () => {
    expect(
      nativeChatComposerFooterParts({
        hostLabel: 'Local Mac',
        folderPath: '/Users/dev/workspaces/orca-1687',
        live,
        accountLabel: 'dev@example.com'
      })
    ).toEqual(['Local Mac', 'orca-1687', 'ctx 35%', 'dev@example.com', '5h 42% / 7d 10%'])
  })

  it('takes the folder name from a Windows path too', () => {
    expect(
      nativeChatComposerFooterParts({
        hostLabel: null,
        folderPath: 'C:\\work\\repo\\',
        live: null,
        accountLabel: null
      })
    ).toEqual(['repo'])
  })

  it('leaves out what the pane has not reported yet', () => {
    expect(
      nativeChatComposerFooterParts({
        hostLabel: 'devbox',
        folderPath: '/srv/repo',
        live: { ...live, contextPercent: null, sevenDayPercent: null },
        accountLabel: null
      })
    ).toEqual(['devbox', 'repo', '5h 42%'])
  })
})

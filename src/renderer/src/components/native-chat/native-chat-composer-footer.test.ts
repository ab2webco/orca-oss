import { describe, expect, it } from 'vitest'
import {
  accountInitials,
  isNativeChatComposerFooterEmpty,
  nativeChatComposerFooterModel
} from './native-chat-composer-footer'

const live = {
  paneKey: 'tab-1:leaf-1',
  accountId: 'acct-1',
  contextPercent: 35.4,
  fiveHourPercent: 42,
  sevenDayPercent: 109.6,
  updatedAt: 1
}

describe('nativeChatComposerFooterModel', () => {
  it('gives machine, folder, rounded context, account initials and both quota windows', () => {
    expect(
      nativeChatComposerFooterModel({
        hostLabel: 'Local Mac',
        folderPath: '/Users/dev/workspaces/orca-1687',
        live,
        accountLabel: 'dev.ops@example.com'
      })
    ).toEqual({
      hostLabel: 'Local Mac',
      folderName: 'orca-1687',
      folderPath: '/Users/dev/workspaces/orca-1687',
      contextPercent: 35,
      account: { email: 'dev.ops@example.com', initials: 'DO' },
      quota: [
        { key: '5h', percent: 42 },
        { key: '7d', percent: 100 }
      ]
    })
  })

  it('takes the folder name from a Windows path and leaves out what was not reported', () => {
    const model = nativeChatComposerFooterModel({
      hostLabel: null,
      folderPath: 'C:\\work\\repo\\',
      live: { ...live, contextPercent: null, sevenDayPercent: null },
      accountLabel: null
    })
    expect(model.folderName).toBe('repo')
    expect(model.contextPercent).toBeNull()
    expect(model.quota).toEqual([{ key: '5h', percent: 42 }])
  })

  it('is empty when nothing is known', () => {
    expect(
      isNativeChatComposerFooterEmpty(
        nativeChatComposerFooterModel({
          hostLabel: null,
          folderPath: null,
          live: null,
          accountLabel: null
        })
      )
    ).toBe(true)
  })
})

describe('accountInitials', () => {
  it('takes two letters from the local part', () => {
    expect(accountInitials('fabian.altahona@example.com')).toBe('FA')
    expect(accountInitials('dev@example.com')).toBe('DE')
  })
})

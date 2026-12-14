import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))

import { prepareAiVaultSessionResume } from './ai-vault-resume'

const chatSource = {
  sourceChat: { sessionId: 'chat-0001', workspaceId: 'r1::/repo/wt' },
  fork: true
} as const

describe('prepareAiVaultSessionResume', () => {
  it("sends 'Continue in terminal' from a structured chat to the chat's own preparation", async () => {
    const prepared = { useRealCodexHome: false }
    const prepareChatTerminalResume = vi.fn(async () => prepared)
    const prepareSessionResume = vi.fn()

    expect(
      await prepareAiVaultSessionResume(chatSource, {
        prepareChatTerminalResume,
        prepareSessionResume
      })
    ).toBe(prepared)
    expect(prepareChatTerminalResume).toHaveBeenCalledWith(chatSource)
    expect(prepareSessionResume).not.toHaveBeenCalled()
  })

  it('refuses a chat source on a host that cannot open chats in a terminal', async () => {
    await expect(prepareAiVaultSessionResume(chatSource, {})).rejects.toThrow(
      'cannot be opened in a terminal'
    )
  })
})

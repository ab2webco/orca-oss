import { describe, expect, it } from 'vitest'
import { GameLeads } from './orchestrator-game-leads'
import type { GameBoardProject } from './orchestrator-game-board'

const projectFor = (handle: string): GameBoardProject => ({
  key: 'repo:a',
  isMember: false,
  memberTicket: null,
  lead: { handle, paneKey: null }
})

/** One project whose live lead is term_old; `caller` is the pane calling in. */
async function ledByOld() {
  const call = { caller: 'term_old' }
  const game = new GameLeads({
    projectOf: async () => projectFor(call.caller),
    isLive: () => true,
    focus: async () => undefined
  })
  await game.register({ project: 'cineco', label: 'Ana', claim: true })
  return { game, call }
}

const claim = (game: GameLeads, fresh: boolean) =>
  game.register({ project: 'cineco', label: 'Ana', claim: true, fresh })

describe('GameLeads while the lead rotates (ORCA-1338)', () => {
  it("lets the new tab's fresh claim replace the live lead, only during the rotation", async () => {
    const { game, call } = await ledByOld()

    const during = await game.rotating({}, async ({ outgoing }) => {
      call.caller = 'term_new'
      const claimed = await claim(game, true)
      return { outgoing, claimed, live: await game.liveLeadOf('repo:a') }
    })

    expect(during).toEqual({
      outgoing: 'term_old',
      claimed: { registered: true },
      live: 'term_new'
    })
  })

  it('still refuses a claim without fresh during the rotation, and a fresh one after it', async () => {
    const { game, call } = await ledByOld()

    const plain = await game.rotating({}, async () => {
      call.caller = 'term_b'
      return claim(game, false)
    })
    call.caller = 'term_b'
    const after = await claim(game, true)

    expect(plain).toEqual({ registered: false, live: { handle: 'term_old' } })
    expect(after).toEqual({ registered: false, live: { handle: 'term_old' } })
  })

  it('refuses a second rotation of the project while one runs, so it opens no second tab (ORCA-1607)', async () => {
    const { game } = await ledByOld()
    let finish = (): void => {}
    let started = (): void => {}
    const running = new Promise<void>((resolve) => (started = resolve))
    const first = game.rotating({}, async () => {
      started()
      await new Promise<void>((resolve) => (finish = resolve))
      return 'first'
    })
    await running
    const opened: string[] = []

    await expect(
      game.rotating({}, async () => {
        opened.push('second tab')
        return 'second'
      })
    ).rejects.toThrow("A rotation of this project's lead is already running")
    finish()

    await expect(first).resolves.toBe('first')
    expect(opened).toEqual([])
    await expect(game.rotating({}, async () => 'after')).resolves.toBe('after')
  })

  it('rotates nothing for a caller that is not the live lead', async () => {
    const { game, call } = await ledByOld()
    call.caller = 'term_b'

    await expect(game.rotating({}, async () => 'rotated')).resolves.toBeNull()
  })
})

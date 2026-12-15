import { describe, expect, it } from 'vitest'
import type { GameBoardLead, GameBoardProject, GameLeadNote } from './orchestrator-game-board'
import { GameOwnerPoster, gameOwnerPostNote } from './orchestrator-game-owner-post'

const LEAD: GameBoardLead = { handle: 'term_lead', paneKey: 'tab_lead:1' } as GameBoardLead
const project = (over: Partial<GameBoardProject> = {}): GameBoardProject =>
  ({ key: 'repo:r', lead: LEAD, isMember: false, ...over }) as GameBoardProject

function poster(of: GameBoardProject, delivered = true) {
  const told: { lead: GameBoardLead; note: GameLeadNote }[] = []
  const posts = new GameOwnerPoster({
    projectOf: async () => of,
    tellLead: (lead, note) => {
      told.push({ lead, note })
      return delivered
    }
  })
  return { posts, told }
}

describe('GameOwnerPoster (ORCA-1702)', () => {
  it("sends the person's words to the lead as owner mail it answers in the thread", async () => {
    const { posts, told } = poster(project())

    await expect(
      posts.post({ worktreeId: 'wt', text: 'Pause ORCA-12 until the release.', ticket: 'ORCA-12' })
    ).resolves.toEqual({ delivered: true })

    expect(told).toHaveLength(1)
    expect(told[0]?.lead).toBe(LEAD)
    expect(told[0]?.note.subject).toBe(
      'Owner in the Team thread on ORCA-12: Pause ORCA-12 until the release.'
    )
    expect(told[0]?.note.body).toMatch(/^Pause ORCA-12 until the release\.\n/)
    expect(told[0]?.note.body).toContain('orca orchestration reply')
    expect(told[0]?.note.payload).toEqual({
      ownerPost: true,
      text: 'Pause ORCA-12 until the release.',
      ticket: 'ORCA-12'
    })
  })

  it('refuses a member, a project with no lead, and says when the mail was not written', async () => {
    await expect(poster(project({ isMember: true })).posts.post({ text: 'Hi' })).rejects.toThrow(
      /member writes to its lead/
    )
    await expect(poster(project({ lead: null })).posts.post({ text: 'Hi' })).rejects.toThrow(
      /no live lead/
    )
    await expect(poster(project(), false).posts.post({ text: 'Hi' })).rejects.toThrow(
      /did not reach the lead/
    )
  })
})

describe('gameOwnerPostNote', () => {
  it('names no ticket when the person writes to the whole team, and clips a long subject', () => {
    const note = gameOwnerPostNote({ text: 'x'.repeat(120), ticket: '  ' })

    expect(note.subject.startsWith('Owner in the Team thread: ')).toBe(true)
    expect(note.subject.length).toBeLessThan(120)
    expect(note.payload).toMatchObject({ ticket: null })
  })
})

describe('GameOwnerPoster: an @name post (ORCA-1754)', () => {
  it('sends the words to that member and tells the lead once, with nothing to answer', async () => {
    const told: GameLeadNote[] = []
    const sent: { ticket: string; text: string }[] = []
    const posts = new GameOwnerPoster({
      projectOf: async () => project(),
      tellLead: (_lead, note) => {
        told.push(note)
        return true
      },
      mentionMember: async (_project, ticket, text) => {
        sent.push({ ticket, text })
        return { id: 'msg_9', ticket: 'ORCA-2' }
      }
    })

    await expect(posts.post({ text: '@Nibbles rebase first', to: 'Nibbles' })).resolves.toEqual({
      delivered: true,
      to: 'ORCA-2'
    })

    expect(sent).toEqual([{ ticket: 'Nibbles', text: '@Nibbles rebase first' }])
    expect(told).toHaveLength(1)
    expect(told[0]?.payload).toEqual({
      ownerMention: 'msg_9',
      ticket: 'ORCA-2',
      text: '@Nibbles rebase first'
    })
    expect(told[0]?.body).toContain('no reply is needed')
  })

  it('posts to the lead as before when no member is named', async () => {
    const { posts, told } = poster(project())
    await posts.post({ text: 'Hi team' })
    expect(told[0]?.note.payload.ownerPost).toBe(true)
  })
})

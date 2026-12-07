import { describe, expect, it } from 'vitest'
import { DEFAULT_GAME_LEAD, parseGameLead, resolveGameLead } from './orchestrator-game-lead'
import { gameLeadBriefOf } from './orchestrator-game-lead-brief'
import { parseGameMergePolicy } from './orchestrator-game-merge-policy'

const KEY = 'orchestratorGame.orchestrator.mergePolicy'

describe('orchestratorGame.orchestrator.mergePolicy in orca.yaml (ORCA-1337)', () => {
  it('reads who approves and which PRs wait for the person, with lead and none when left out', () => {
    expect(parseGameMergePolicy({ approver: 'owner' })).toEqual({
      approver: 'owner',
      ownerWaits: 'none'
    })
    expect(parseGameMergePolicy({ ownerWaits: 'user-visible' })).toEqual({
      approver: 'lead',
      ownerWaits: 'user-visible'
    })
    expect(parseGameMergePolicy({ ownerWaits: 'over-lines', overLines: 400 })).toEqual({
      approver: 'lead',
      ownerWaits: 'over-lines',
      overLines: 400
    })
  })

  it('reads autoReview as on only when true, and off when false or left out (ORCA-1520)', () => {
    expect(parseGameMergePolicy({ approver: 'owner', autoReview: true })).toEqual({
      approver: 'owner',
      ownerWaits: 'none',
      autoReview: true
    })
    expect(
      parseGameMergePolicy({ ownerWaits: 'over-lines', overLines: 400, autoReview: true })
    ).toEqual({ approver: 'lead', ownerWaits: 'over-lines', overLines: 400, autoReview: true })
    expect(parseGameMergePolicy({ approver: 'lead', autoReview: false })).toEqual({
      approver: 'lead',
      ownerWaits: 'none'
    })
    expect(parseGameMergePolicy({ approver: 'lead', autoReview: 'yes' })).toBe(
      `${KEY}.autoReview must be true or false`
    )
  })

  it('reads secondReview as on only when true, off by default, beside autoReview (ORCA-1615)', () => {
    expect(
      parseGameMergePolicy({ approver: 'lead', autoReview: true, secondReview: true })
    ).toEqual({ approver: 'lead', ownerWaits: 'none', autoReview: true, secondReview: true })
    expect(parseGameMergePolicy({ approver: 'lead', secondReview: false })).toEqual({
      approver: 'lead',
      ownerWaits: 'none'
    })
    expect(parseGameMergePolicy({ approver: 'lead', secondReview: 'codex' })).toBe(
      `${KEY}.secondReview must be true or false`
    )
  })

  it('drops the whole key with a warning rather than read half a policy', () => {
    expect(parseGameMergePolicy('lead')).toBe(
      `${KEY} must be a mapping with approver and ownerWaits`
    )
    expect(parseGameMergePolicy({ approver: 'jev' })).toBe(`${KEY}.approver must be lead or owner`)
    expect(parseGameMergePolicy({ ownerWaits: 'big' })).toBe(
      `${KEY}.ownerWaits must be none, user-visible or over-lines`
    )
    expect(parseGameMergePolicy({ ownerWaits: 'over-lines' })).toBe(
      `${KEY}.overLines must be a whole number of lines from 1 to 100000`
    )
    expect(parseGameMergePolicy({ overLines: 400 })).toBe(
      `${KEY}.overLines is read only with ownerWaits: over-lines`
    )
    expect(parseGameMergePolicy({ approver: 'lead', reviewers: 2 })).toBe(
      `${KEY}.reviewers is not a known setting`
    )
    expect(parseGameLead({ cap: 3, mergePolicy: { approver: 'jev' } })).toEqual({
      value: { cap: 3 },
      warnings: [`${KEY}.approver must be lead or owner`]
    })
  })

  it('resolves through the layers like every lead key, and stays unset when no layer sets it', () => {
    expect(resolveGameLead([undefined])).not.toHaveProperty('mergePolicy')
    expect(
      resolveGameLead([
        { mergePolicy: { approver: 'owner', ownerWaits: 'none' } },
        { mergePolicy: { approver: 'lead', ownerWaits: 'over-lines', overLines: 300 } }
      ]).mergePolicy
    ).toEqual({ approver: 'lead', ownerWaits: 'over-lines', overLines: 300 })
  })
})

describe("the lead brief's merge rules (ORCA-1337)", () => {
  const brief = (mergePolicy?: Parameters<typeof parseGameMergePolicy>[0]) =>
    gameLeadBriefOf(
      {
        ...DEFAULT_GAME_LEAD,
        ...(mergePolicy ? { mergePolicy: parseGameMergePolicy(mergePolicy) as never } : {})
      },
      'orca-oss'
    )

  it('says nothing about a merge policy when the project sets none', () => {
    expect(brief()).not.toContain('Merge policy')
  })

  it('has the lead approve after an independent review, with no author conclusions handed over', () => {
    const text = brief({ approver: 'lead' })

    expect(text).toContain('you approve each PR after an independent review')
    expect(text).toContain('`orca game review <ticket>`')
    expect(text).toContain("the ticket's acceptance and none of your conclusions")
    expect(text).not.toContain('also waits for')
  })

  it('tells the lead Orca starts the reviewer itself only with autoReview on (ORCA-1520)', () => {
    expect(brief({ approver: 'lead' })).not.toContain('autoReview is on')
    const text = brief({ approver: 'owner', autoReview: true })

    expect(text).toContain('autoReview is on: Orca starts that reviewer itself')
    expect(text).toContain('`orca game watch --lead` alerts when it did or could not')
  })

  it('tells the lead about the second reviewer only with secondReview on, started by autoReview or by hand (ORCA-1615)', () => {
    expect(brief({ approver: 'lead', autoReview: true })).not.toContain('secondReview')
    const auto = brief({ approver: 'lead', autoReview: true, secondReview: true })
    expect(auto).toContain('autoReview first starts `orca game review <ticket> --codex`')
    expect(auto).toContain('a blind same-provider reviewer when none has a Codex account')
    const byHand = brief({ approver: 'lead', secondReview: true })
    expect(byHand).toContain('run `orca game review <ticket> --codex` first')
    expect(byHand).not.toContain('autoReview first starts')
  })

  it('names the PRs that wait for the person: user-visible by the lead, or over N lines', () => {
    expect(brief({ ownerWaits: 'user-visible' })).toContain('you judge which PRs those are')
    expect(brief({ ownerWaits: 'over-lines', overLines: 400 })).toContain(
      "A PR over 400 changed lines outside tests also waits for the person's yes"
    )
  })

  it('sends every PR to the person when they approve', () => {
    const text = brief({ approver: 'owner', ownerWaits: 'user-visible' })

    expect(text).toContain('the person approves every PR')
    expect(text).toContain('ask them with `orca game ask-owner` before you queue it')
    expect(text).not.toContain('you judge which PRs')
  })
})

import { describe, expect, it } from 'vitest'

import {
  isLeadPhase,
  stewardLeadMomentOf,
  stewardLeadPromptMomentOf
} from '../hooks/steward-lead-rules'
import { stewardChoiceOf } from '../hooks/steward-rules'

const bash = (command: string) => ({ tool: 'Bash', command })

describe('stewardLeadMomentOf (ORCA-1606)', () => {
  it.each([
    ['orca game launch ORCA-12', 'deciding', 'lead-decide'],
    ['"/opt/orca/bin/orca" game merge 1740', 'deciding', 'lead-decide'],
    ['gh pr view 12 && gh pr merge 12 --squash', 'deciding', 'lead-decide'],
    ['orca orchestration reply --id m1 --body ok', 'deciding', 'lead-decide'],
    ['gh pr diff 1740', 'reviewing', 'lead-review'],
    ['git  show  HEAD', 'reviewing', 'lead-review'],
    ['orca game triage ORCA-12', 'reviewing', 'lead-review'],
    ['orca game state --json', 'watching', 'lead-watch'],
    ['orca orchestration check --terminal t', 'watching', 'lead-watch'],
    ['gh run view 4471', 'watching', 'lead-watch']
  ])('%s is %s', (command, phase, reason) => {
    expect(stewardLeadMomentOf(null, bash(command))).toEqual({ phase, reason })
  })

  it('reads the tools the lead decides, watches and reviews with', () => {
    expect(stewardLeadMomentOf(null, { tool: 'AskUserQuestion' })?.phase).toBe('deciding')
    expect(stewardLeadMomentOf(null, { tool: 'Monitor' })?.phase).toBe('watching')
    expect(stewardLeadMomentOf(null, { tool: 'Read' })?.phase).toBe('reviewing')
  })

  it('is no moment for a command it does not know, or the phase it is already in', () => {
    expect(stewardLeadMomentOf(null, bash('ls -la'))).toBeNull()
    expect(stewardLeadMomentOf(null, { tool: 'Edit' })).toBeNull()
    expect(stewardLeadMomentOf('watching', bash('orca game fleet'))).toBeNull()
  })
})

describe('stewardLeadPromptMomentOf', () => {
  it("decides on the person's prompt, at the terminal or from the phone", () => {
    expect(stewardLeadPromptMomentOf('watching', 'composer')).toEqual({
      phase: 'deciding',
      reason: 'person'
    })
    expect(stewardLeadPromptMomentOf(null, 'bridge')?.phase).toBe('deciding')
  })

  it('watches on a watch line or a task notice, and leaves any other origin alone', () => {
    expect(stewardLeadPromptMomentOf('deciding', 'plugin')?.phase).toBe('watching')
    expect(stewardLeadPromptMomentOf('deciding', 'task-notification')?.phase).toBe('watching')
    expect(stewardLeadPromptMomentOf('deciding', 'unclassified')).toBeNull()
  })
})

describe("the lead's phases in stewardChoiceOf", () => {
  const SONNET = { model: 'claude-sonnet-5-5', effort: 'medium' } as const
  const OPUS = { model: 'claude-opus-5-5', effort: 'medium' } as const

  it('watches at low effort on the model the lead runs, so its cache stays', () => {
    expect(stewardChoiceOf({ phase: 'watching', plan: null, current: SONNET }).pick).toEqual({
      model: 'claude-sonnet-5-5',
      effort: 'low'
    })
  })

  it('reviews and decides at high, never below Opus 5.5', () => {
    for (const phase of ['reviewing', 'deciding'] as const) {
      expect(stewardChoiceOf({ phase, plan: null, current: SONNET })).toEqual({
        pick: { model: 'claude-opus-5-5', effort: 'high' },
        source: 'default',
        isFloored: true
      })
      expect(stewardChoiceOf({ phase, plan: null, current: OPUS }).isFloored).toBe(false)
    }
  })

  it('tells a lead phase from a member one', () => {
    expect(['watching', 'reviewing', 'deciding', 'pr-ci', null].map(isLeadPhase)).toEqual([
      true,
      true,
      true,
      false,
      false
    ])
  })
})

import { describe, expect, it } from 'vitest'
import { parseOrcaYaml } from './orca-yaml'
import {
  withOrcaYamlGameMergePolicy,
  withOrcaYamlGameSecondReview
} from './orca-yaml-game-merge-policy-edit'

const lines = (...rows: string[]): string => [...rows, ''].join('\n')

const FILE = lines(
  '# Project hooks',
  'scripts:',
  '  setup: pnpm install # keep this',
  'orchestratorGame:',
  '  orchestrator:',
  '    cap: 4 # two per host',
  '    mergePolicy:',
  '      approver: lead # after the review',
  '      ownerWaits: over-lines',
  '      overLines: 400 # repo rule'
)

describe('withOrcaYamlGameMergePolicy', () => {
  it('writes the policy into an empty file, which then parses as that policy', () => {
    const edited = withOrcaYamlGameMergePolicy('', { approver: 'owner', ownerWaits: 'none' })
    expect(edited).toEqual({
      ok: true,
      text: lines(
        'orchestratorGame:',
        '  orchestrator:',
        '    mergePolicy:',
        '      approver: owner',
        '      ownerWaits: none'
      )
    })
    expect(
      parseOrcaYaml(edited.ok ? edited.text : '')?.orchestratorGame?.orchestrator?.mergePolicy
    ).toEqual({ approver: 'owner', ownerWaits: 'none' })
  })

  it('changes only the keys that differ and keeps every other line and comment', () => {
    const edited = withOrcaYamlGameMergePolicy(FILE, {
      approver: 'lead',
      ownerWaits: 'over-lines',
      overLines: 250
    })
    expect(edited).toEqual({ ok: true, text: FILE.replace('overLines: 400', 'overLines: 250') })
  })

  it('drops overLines when the PRs that wait are no longer counted by lines', () => {
    const edited = withOrcaYamlGameMergePolicy(FILE, { approver: 'lead', ownerWaits: 'none' })
    expect(edited.ok && edited.text).toBe(
      lines(
        '# Project hooks',
        'scripts:',
        '  setup: pnpm install # keep this',
        'orchestratorGame:',
        '  orchestrator:',
        '    cap: 4 # two per host',
        '    mergePolicy:',
        '      approver: lead # after the review',
        '      ownerWaits: none'
      )
    )
  })

  it('turns autoReview on and off, and keeps it through a change to another key (ORCA-1520)', () => {
    const policy = { approver: 'lead', ownerWaits: 'over-lines', overLines: 400 } as const
    const on = withOrcaYamlGameMergePolicy(FILE, { ...policy, autoReview: true })
    const onText = `${FILE}      autoReview: true\n`
    expect(on).toEqual({ ok: true, text: onText })
    expect(
      withOrcaYamlGameMergePolicy(onText, { ...policy, overLines: 250, autoReview: true })
    ).toEqual({ ok: true, text: onText.replace('overLines: 400', 'overLines: 250') })
    expect(withOrcaYamlGameMergePolicy(onText, policy)).toEqual({ ok: true, text: FILE })
  })

  it('round-trips orchestratorGame.secondReview at the top level, beside an untouched mergePolicy (ORCA-1615)', () => {
    const text = `${FILE}  secondReview: true\n`
    expect(withOrcaYamlGameSecondReview(FILE, true)).toEqual({ ok: true, text })
    const parsed = parseOrcaYaml(text)?.orchestratorGame
    expect(parsed?.secondReview).toBe(true)
    expect(parsed?.orchestrator?.mergePolicy).toEqual({
      approver: 'lead',
      ownerWaits: 'over-lines',
      overLines: 400
    })
    expect(withOrcaYamlGameSecondReview(text, false)).toEqual({ ok: true, text: FILE })
    expect(
      withOrcaYamlGameSecondReview(lines('orchestratorGame:', '  secondReview: true'), false)
    ).toEqual({
      ok: true,
      text: '{}\n'
    })
  })

  it('removes the policy with null, and the sections it leaves empty', () => {
    const kept = withOrcaYamlGameMergePolicy(FILE, null)
    expect(kept.ok && kept.text).toBe(
      lines(
        '# Project hooks',
        'scripts:',
        '  setup: pnpm install # keep this',
        'orchestratorGame:',
        '  orchestrator:',
        '    cap: 4 # two per host'
      )
    )
    const only = lines(
      'scripts:',
      '  setup: x',
      'orchestratorGame:',
      '  orchestrator:',
      '    mergePolicy: { approver: lead, ownerWaits: none }'
    )
    expect(withOrcaYamlGameMergePolicy(only, null)).toEqual({
      ok: true,
      text: lines('scripts:', '  setup: x')
    })
  })

  it('fills a bare orchestratorGame key and replaces a policy that is not a mapping', () => {
    expect(
      withOrcaYamlGameMergePolicy('orchestratorGame:\n', { approver: 'lead', ownerWaits: 'none' })
    ).toEqual({
      ok: true,
      text: lines(
        'orchestratorGame:',
        '  orchestrator:',
        '    mergePolicy:',
        '      approver: lead',
        '      ownerWaits: none'
      )
    })
    const scalar = lines('orchestratorGame:', '  orchestrator:', '    mergePolicy: lead')
    const edited = withOrcaYamlGameMergePolicy(scalar, { approver: 'lead', ownerWaits: 'none' })
    expect(
      parseOrcaYaml(edited.ok ? edited.text : '')?.orchestratorGame?.orchestrator?.mergePolicy
    ).toEqual({ approver: 'lead', ownerWaits: 'none' })
  })

  it('refuses a file with a syntax error or an orchestrator that is not a mapping', () => {
    const policy = { approver: 'lead', ownerWaits: 'none' } as const
    expect(withOrcaYamlGameMergePolicy('scripts: [unclosed', policy)).toEqual({
      ok: false,
      reason: 'invalid'
    })
    expect(withOrcaYamlGameMergePolicy('orchestratorGame:\n  orchestrator: [a]\n', policy)).toEqual(
      { ok: false, reason: 'invalid' }
    )
  })
})

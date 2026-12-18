import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { parseGameLead } from './orchestrator-game-lead'
import { GAME_MEMBER_REPORT_RULES, withGameMemberNotes } from './orchestrator-game-member-notes'

const repoLead = () => {
  const config = parse(readFileSync(resolve(__dirname, '../../orca.yaml'), 'utf8'))
  return parseGameLead(config.orchestratorGame.orchestrator)
}

describe("this repo's member brief", () => {
  // Why: three PRs went red on Site check on 2026-12-07 for an English doc with no es pair stamped (ORCA-1625).
  it('tells a member that edits an English doc to update, stamp and check its es pair', () => {
    const { value, warnings } = repoLead()
    expect(warnings).toEqual([])

    const brief = withGameMemberNotes('Work on ORCA-1: a doc fix', null, value?.memberRules)

    expect(brief.slice(brief.indexOf(GAME_MEMBER_REPORT_RULES) + GAME_MEMBER_REPORT_RULES.length))
      .toMatchInlineSnapshot(`
        "

        Project rules:
        - Before you push a change to an English doc under docs/user or docs/reference, run
          \`pnpm translations check\` in site/. For each doc it lists, update the \`es/\` pair in the
          same PR and stamp it with \`pnpm translations stamp <es file>\`; the Site check fails
          without it.
        - Inside an Orca brief, the brief decides push, PR and merge, over any personal rule that
          says otherwise."
      `)
  })

  // Why: members can address each other in the Team thread without looping on thanks (ORCA-1754).
  it('tells a member how to @mention another and never to answer an acknowledgement', () => {
    expect(GAME_MEMBER_REPORT_RULES).toContain('name them with `@name` or `@ticket`')
    expect(GAME_MEMBER_REPORT_RULES).toContain('Never answer a thank-you or an acknowledgement')
  })
})

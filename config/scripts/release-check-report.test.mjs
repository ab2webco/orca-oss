import { describe, expect, it } from 'vitest'
import {
  buildReport,
  redact,
  renderEscapes,
  renderMarkdown,
  renderWhatToTest
} from './release-check-report.mjs'
import { rangeEntries } from './release-check-range.mjs'

const range = {
  from: 'v1.0.0-lab.1',
  to: 'HEAD',
  entries: rangeEntries([
    'fix(team-scene): the lead finishes its walk (ORCA-3) (#30)',
    'feat(game): review state on the phone (ORCA-2) (#21)',
    'fix(game): review state follow-up (ORCA-2) (#22)',
    'ci: faster cache (#15)',
    'fix(game): body not readable (ORCA-9) (#99)'
  ])
}

const prs = new Map([
  [
    30,
    {
      body: '## What to test\n\nWatch the lead walk to an asker.\nVerified live: no - unit tests only\n\n## Visual Proof\n\nN/A',
      files: [
        'src/renderer/src/components/team-scene/lead.ts',
        'src/renderer/src/components/team-scene/lead.test.ts'
      ]
    }
  ],
  [
    21,
    {
      body: '## What to test\n\nOpen the phone Team drawer.\nVerified live: yes\n\n## Visual Proof\n\n![after](https://github.com/user-attachments/assets/x1)',
      files: ['mobile/src/team-drawer/row.tsx']
    }
  ],
  [
    22,
    {
      body: '## Why\n\nfollow-up',
      files: ['src/main/game.ts', 'mobile/pnpm-lock.yaml', 'mobile/package.json']
    }
  ],
  [
    15,
    {
      body: '## What to test\n\nN/A: CI only.\nVerified live: yes',
      files: ['.github/workflows/pr.yml']
    }
  ]
])

const repo = 'acme/app'

describe('buildReport', () => {
  const report = buildReport({ range, prs, repo })

  it('groups PRs under their ticket in log order, and keeps PRs with no ticket apart', () => {
    expect(report.tickets.map((one) => [one.id, one.prs.map((pr) => pr.number)])).toEqual([
      ['ORCA-3', [30]],
      ['ORCA-2', [21, 22]],
      ['ORCA-9', [99]]
    ])
    expect(report.untracked.map((pr) => pr.number)).toEqual([15])
  })

  it('lists every PR merged without live verification', () => {
    expect(report.notVerifiedLive.map((pr) => [pr.number, pr.verifiedLive.state])).toEqual([
      [30, 'no'],
      [22, 'missing'],
      [99, 'missing']
    ])
  })

  it('lists user-visible changes by their non-test files or captures', () => {
    expect(report.userVisible.map((pr) => [pr.number, pr.captures.urls.length])).toEqual([
      [30, 0],
      [21, 1]
    ])
  })

  it('counts what is missing', () => {
    expect(report.counts).toEqual({
      tickets: 3,
      prs: 5,
      missingWhatToTest: 2,
      notVerifiedLive: 3,
      userVisibleWithoutCaptures: 1,
      unread: 1,
      ticketsWithPartsLeft: null,
      parityGaps: null,
      openEscapes: null
    })
  })
})

describe('renderMarkdown', () => {
  const markdown = renderMarkdown(buildReport({ range, prs, repo }))

  it('names the range and each ticket with its what-to-test line or a flag', () => {
    expect(markdown).toContain('# Release check: v1.0.0-lab.1..HEAD')
    expect(markdown).toContain(
      '- **ORCA-3** the lead finishes its walk ([#30](https://github.com/acme/app/pull/30)): Watch the lead walk to an asker.'
    )
    expect(markdown).toContain(
      'review state follow-up ([#22](https://github.com/acme/app/pull/22)): **no what-to-test line**'
    )
    expect(markdown).toContain('**PR body not read**')
  })

  it('has the live-verification and captures sections', () => {
    expect(markdown).toContain('## Merged without live verification')
    expect(markdown).toContain('([#30](https://github.com/acme/app/pull/30)): unit tests only')
    expect(markdown).toContain('([#99](https://github.com/acme/app/pull/99)): PR body not read')
    expect(markdown).toContain('## User-visible changes and their captures')
    expect(markdown).toMatch(/#30\S*\): \*\*no captures\*\*/)
    expect(markdown).toContain('[capture 1](https://github.com/user-attachments/assets/x1)')
  })
})

describe('the multi-PR section', () => {
  const plans = {
    planned: 2,
    tickets: [
      {
        id: 'ORCA-2',
        state: 'In Progress',
        parts: [
          { id: 'P2', title: 'phone side on box.lan', state: 'open', prs: [], tickets: [] },
          { id: 'P3', title: 'scene', state: 'open', prs: [40], tickets: [] },
          {
            id: 'P4',
            title: 'parity',
            state: 'ticketed',
            prs: [],
            tickets: ['ORCA-5'],
            ticketStates: [{ id: 'ORCA-5', state: 'Todo' }]
          }
        ]
      }
    ],
    unread: [{ id: 'ORCA-3', error: 'runtime closed the connection' }]
  }

  it('lists each part left, with what it is waiting on', () => {
    const report = buildReport({ range, prs, repo, plans })
    expect(report.counts.ticketsWithPartsLeft).toBe(1)
    const markdown = renderMarkdown(report)
    expect(markdown).toContain('Multi-PR tickets with a part left: 1.')
    expect(markdown).toContain('2 tickets in this release carry a split plan; 1 have a part left.')
    expect(markdown).toContain('- **ORCA-2** (In Progress)')
    expect(markdown).toContain('  - P2 phone side on [host]: **neither merged nor ticketed**')
    expect(markdown).toContain('  - P3 scene: **neither merged nor ticketed** (unmerged #40)')
    expect(markdown).toContain('  - P4 parity: in ORCA-5 (Todo)')
    expect(markdown).toContain('- **ORCA-3**: **Plane not read** (runtime closed the connection)')
  })

  it('says the section was not checked when Plane was not read', () => {
    const markdown = renderMarkdown(buildReport({ range, prs, repo }))
    expect(markdown).toContain('## Multi-PR tickets with a part left')
    expect(markdown).toContain('_Not checked: run without `--no-plane`')
    expect(markdown).not.toContain('Multi-PR tickets with a part left:')
  })
})

describe('the parity section', () => {
  const parity = {
    pairs: [
      {
        pair: 'Desktop -> phone',
        rows: 3,
        gaps: [
          {
            behaviour: 'Answer an ask',
            port: 'partial: text only',
            state: 'partial',
            ticket: 'ORCA-7'
          },
          { behaviour: 'Team scene', port: 'no', state: 'no', ticket: '' }
        ]
      },
      { pair: 'Local -> paired host', rows: 2, gaps: [] }
    ],
    changed: [{ pair: 'Desktop -> phone', behaviour: 'Answer an ask', from: 'no', to: 'partial' }]
  }

  it('lists each pair with its gaps, and the rows changed in the range', () => {
    const report = buildReport({ range, prs, repo, parity })
    expect(report.counts.parityGaps).toBe(2)
    const markdown = renderMarkdown(report)
    expect(markdown).toContain('Parity gaps: 2.')
    expect(markdown).toContain('### Desktop -> phone: 2 of 3 behaviours not fully ported')
    expect(markdown).toContain('- Answer an ask: **partial**: text only (ORCA-7)')
    expect(markdown).toContain('- Team scene: **no**\n')
    expect(markdown).toContain('### Local -> paired host: 0 of 2 behaviours not fully ported')
    expect(markdown).toContain('### Rows changed since v1.0.0-lab.1')
    expect(markdown).toContain('- Desktop -> phone, Answer an ask: no -> partial')
  })

  it('says none changed, or that the table is missing at the range end', () => {
    const quiet = renderMarkdown(
      buildReport({ range, prs, repo, parity: { ...parity, changed: [] } })
    )
    expect(quiet).toMatch(/### Rows changed since v1\.0\.0-lab\.1\n\n_None\._/)
    const missing = renderMarkdown(buildReport({ range, prs, repo }))
    expect(missing).toContain('_Not checked: `docs/reference/release-parity.md` is not in HEAD._')
    expect(missing).not.toContain('Parity gaps:')
  })
})

describe('renderWhatToTest', () => {
  it('keeps only the lines a person can follow, for the release notes', () => {
    const text = renderWhatToTest(buildReport({ range, prs, repo }))
    expect(text.split('\n')).toEqual([
      '- Watch the lead walk to an asker. (ORCA-3)',
      '- Open the phone Team drawer. (ORCA-2)'
    ])
  })

  it('is empty when nothing has a line', () => {
    expect(renderWhatToTest(buildReport({ range, prs: new Map(), repo }))).toBe('')
  })
})

describe('redact', () => {
  it('hides emails, home paths and local host names from copied PR text', () => {
    expect(
      redact('Ask dev@example.test, open /home/ana/repo/x.ts or C:\\Users\\ana\\x on box.local')
    ).toBe('Ask [email], open [path] or [path] on [host]')
  })

  it('keeps package versions such as tar@7.5.24', () => {
    expect(redact('override tar@7.5.24 and @types/node')).toBe(
      'override tar@7.5.24 and @types/node'
    )
  })

  it('applies to the what-to-test line and the live note in the report', () => {
    const one = {
      from: 'a',
      to: 'b',
      entries: rangeEntries(['fix: x (ORCA-1) (#1)'])
    }
    const data = new Map([
      [
        1,
        { body: '## What to test\n\nRun on mac.lan\nVerified live: no - asked a@b.test', files: [] }
      ]
    ])
    const markdown = renderMarkdown(buildReport({ range: one, prs: data, repo }))
    expect(markdown).toContain('Run on [host]')
    expect(markdown).toContain('asked [email]')
    expect(markdown).not.toMatch(/mac\.lan|a@b\.test/)
  })
})

describe('the escaped defects section', () => {
  const escapes = {
    from: 'v1.0.0-lab.1',
    items: [
      {
        id: 'ORCA-7',
        title: 'scene broke on box.lan',
        state: 'Todo',
        open: true,
        check: { kind: 'parity', text: 'parity: 2D -> 3D, "Each member\'s state"' }
      },
      { id: 'ORCA-8', title: 'no check', state: 'In Progress', open: true, check: null },
      {
        id: 'ORCA-6',
        title: 'odd',
        state: 'Done',
        open: false,
        check: { kind: null, text: 'luck' }
      },
      { id: 'ORCA-5', title: 'unread', state: 'Todo', open: true, check: null, readError: 'gone' }
    ]
  }

  it('lists each escape with the check that should have caught it, flagging none or an unknown one', () => {
    const report = buildReport({ range, prs, repo, escapes })
    expect(report.counts.openEscapes).toBe(3)
    const markdown = renderMarkdown(report)
    expect(markdown).toContain('Open escaped defects: 3.')
    expect(markdown).toContain(
      'labelled `release-escape` in Plane: 3 open, 1 filed since v1.0.0-lab.1 and closed.'
    )
    expect(markdown).toContain(
      '- **ORCA-7** scene broke on [host] (Todo): missed by parity: 2D -> 3D, "Each member\'s state"'
    )
    expect(markdown).toContain('- **ORCA-8** no check (In Progress): **no check named**')
    expect(markdown).toMatch(
      /- \*\*ORCA-6\*\* odd \(Done\): missed by luck \(\*\*not one of what-to-test, /
    )
    expect(markdown).toContain('- **ORCA-5** unread (Todo): **comments not read** (gone)')
  })

  it('says when Plane was not read, or had no escapes', () => {
    expect(renderEscapes(null).join('\n')).toContain('_Not checked: run without `--no-plane`')
    expect(renderEscapes({ error: 'down' }).join('\n')).toContain('**Plane not read** (down)')
    expect(renderEscapes({ from: null, items: [] })).toContain('_None._')
    expect(renderMarkdown(buildReport({ range, prs, repo }))).not.toContain('Open escaped defects:')
  })
})

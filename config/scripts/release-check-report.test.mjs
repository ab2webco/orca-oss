import { describe, expect, it } from 'vitest'
import { buildReport, renderMarkdown, renderWhatToTest } from './release-check-report.mjs'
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
      unread: 1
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

// Builds and renders the release check (ORCA-1339): what to test per merged ticket, what merged
// without live verification, and every user-visible change with its captures.
import { parsePrBody } from './release-check-pr-body.mjs'

const isTestPath = (path) =>
  /(^|\/)(tests?|__tests__|e2e)\//.test(path) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(path)

// Why source roots only: a lockfile or package bump under mobile/ changes nothing a person sees.
const USER_VISIBLE_ROOTS = ['src/renderer/', 'mobile/src/', 'mobile/app/']

function prItem(entry, data) {
  const parsed = parsePrBody(data?.body)
  const files = data?.files ?? []
  const touchesUi = files.some(
    (path) => !isTestPath(path) && USER_VISIBLE_ROOTS.some((root) => path.startsWith(root))
  )
  return {
    number: entry.pr,
    title: entry.title,
    tickets: entry.tickets,
    read: data !== undefined,
    ...parsed,
    userVisible: touchesUi || parsed.captures.urls.length > 0
  }
}

/**
 * @param {{ range: { from: string, to: string, entries: Array<{ title: string, tickets: string[], pr: number | null }> }, prs: Map<number, { body?: string | null, files?: string[] }>, repo: string }} input
 */
export function buildReport({ range, prs, repo }) {
  const items = range.entries.map((entry) =>
    prItem(entry, entry.pr === null ? undefined : prs.get(entry.pr))
  )
  const tickets = new Map()
  for (const item of items) {
    for (const id of item.tickets) {
      if (!tickets.has(id)) {
        tickets.set(id, { id, prs: [] })
      }
      tickets.get(id).prs.push(item)
    }
  }
  const notVerifiedLive = items.filter((item) => item.verifiedLive.state !== 'yes')
  const userVisible = items.filter((item) => item.userVisible)
  return {
    from: range.from,
    to: range.to,
    repo,
    tickets: [...tickets.values()],
    untracked: items.filter((item) => item.tickets.length === 0),
    notVerifiedLive,
    userVisible,
    counts: {
      tickets: tickets.size,
      prs: items.length,
      missingWhatToTest: items.filter((item) => item.whatToTest === null).length,
      notVerifiedLive: notVerifiedLive.length,
      userVisibleWithoutCaptures: userVisible.filter((item) => item.captures.urls.length === 0)
        .length,
      unread: items.filter((item) => !item.read).length
    }
  }
}

const prLink = (repo, item) =>
  item.number === null
    ? 'direct commit'
    : `[#${item.number}](https://github.com/${repo}/pull/${item.number})`

const ticketsOf = (item) => (item.tickets.length > 0 ? item.tickets.join(', ') : 'no ticket')

function whatToTestLine(report, item) {
  const value = !item.read
    ? '**PR body not read**'
    : (item.whatToTest ?? '**no what-to-test line**')
  return `${item.title} (${prLink(report.repo, item)}): ${value}`
}

export function renderMarkdown(report) {
  const { counts } = report
  const lines = [
    `# Release check: ${report.from}..${report.to}`,
    '',
    `${counts.tickets} tickets in ${counts.prs} PRs. Missing a what-to-test line: ${counts.missingWhatToTest}. ` +
      `Not verified live: ${counts.notVerifiedLive}. User-visible without captures: ${counts.userVisibleWithoutCaptures}. ` +
      `PR bodies not read: ${counts.unread}.`,
    '',
    '## What to test',
    ''
  ]
  for (const ticket of report.tickets) {
    if (ticket.prs.length === 1) {
      lines.push(`- **${ticket.id}** ${whatToTestLine(report, ticket.prs[0])}`)
    } else {
      lines.push(`- **${ticket.id}**`)
      for (const item of ticket.prs) {
        lines.push(`  - ${whatToTestLine(report, item)}`)
      }
    }
  }
  for (const item of report.untracked) {
    lines.push(`- _no ticket_ ${whatToTestLine(report, item)}`)
  }
  lines.push('', '## Merged without live verification', '')
  for (const item of report.notVerifiedLive) {
    const why = !item.read
      ? 'PR body not read'
      : item.verifiedLive.state === 'missing'
        ? 'no live-verification line'
        : (item.verifiedLive.note ?? 'not verified live')
    lines.push(`- ${ticketsOf(item)} ${item.title} (${prLink(report.repo, item)}): ${why}`)
  }
  lines.push('', '## User-visible changes and their captures', '')
  for (const item of report.userVisible) {
    const captures =
      item.captures.urls.length === 0
        ? '**no captures**'
        : item.captures.urls.map((url, index) => `[capture ${index + 1}](${url})`).join(', ')
    lines.push(`- ${ticketsOf(item)} ${item.title} (${prLink(report.repo, item)}): ${captures}`)
  }
  return `${lines.join('\n')}\n`
}

/** The release notes' list: only lines a person can follow, so no N/A and nothing missing. */
export function renderWhatToTest(report) {
  const seen = new Set()
  return report.tickets
    .flatMap((ticket) => ticket.prs)
    .filter((item) => item.whatToTest !== null && !/^n\/?a\b/i.test(item.whatToTest))
    .filter((item) => !seen.has(item) && seen.add(item))
    .map((item) => `- ${item.whatToTest} (${item.tickets.join(', ')})`)
    .join('\n')
}

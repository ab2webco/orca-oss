// The release check's report and its Markdown (ORCA-1339).
import { ESCAPE_CHECKS, ESCAPE_LABEL } from './release-check-escapes.mjs'
import { PARITY_DOC } from './release-check-parity.mjs'
import { parsePrBody } from './release-check-pr-body.mjs'

const isTestPath = (path) =>
  /(^|\/)(tests?|__tests__|e2e)\//.test(path) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(path)
// Why source roots only: a lockfile or package bump under mobile/ changes nothing a person sees.
const USER_VISIBLE_ROOTS = ['src/renderer/', 'mobile/src/', 'mobile/app/']

// Why: the lead publishes the page, and PR text is copied as written.
export const redact = (text) =>
  text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/g, '[email]')
    .replace(/(?:\/(?:home|Users)\/|[A-Za-z]:\\Users\\)[^\s`'")]+/g, '[path]')
    .replace(/\b[\w-]+\.(?:local|lan|internal)\b/g, '[host]')

function prItem(entry, data) {
  const parsed = parsePrBody(data?.body)
  const touchesUi = (data?.files ?? []).some(
    (path) => !isTestPath(path) && USER_VISIBLE_ROOTS.some((root) => path.startsWith(root))
  )
  const clean = (text) => (text === null ? null : redact(text))
  return {
    number: entry.pr,
    title: redact(entry.title),
    tickets: entry.tickets,
    read: data !== undefined,
    ...parsed,
    whatToTest: clean(parsed.whatToTest),
    verifiedLive: { ...parsed.verifiedLive, note: clean(parsed.verifiedLive.note) },
    userVisible: touchesUi || parsed.captures.urls.length > 0
  }
}

export function buildReport({ range, prs, repo, plans = null, parity = null, escapes = null }) {
  const items = range.entries.map((entry) => prItem(entry, prs.get(entry.pr)))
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
  const count = (list, test) => list.filter(test).length
  return {
    from: range.from,
    to: range.to,
    repo,
    tickets: [...tickets.values()],
    untracked: items.filter((item) => item.tickets.length === 0),
    notVerifiedLive,
    userVisible,
    plans,
    parity,
    escapes,
    counts: {
      tickets: tickets.size,
      prs: items.length,
      missingWhatToTest: count(items, (item) => item.whatToTest === null),
      notVerifiedLive: notVerifiedLive.length,
      userVisibleWithoutCaptures: count(userVisible, (item) => item.captures.urls.length === 0),
      unread: count(items, (item) => !item.read),
      ticketsWithPartsLeft: plans?.tickets.length ?? null,
      parityGaps: parity?.pairs.reduce((sum, pair) => sum + pair.gaps.length, 0) ?? null,
      openEscapes: escapes?.items?.filter((one) => one.open).length ?? null
    }
  }
}

export function renderMarkdown(report) {
  const { counts, repo } = report
  const pr = (item) =>
    item.number === null
      ? `${item.title} (direct commit)`
      : `${item.title} ([#${item.number}](https://github.com/${repo}/pull/${item.number}))`
  const head = (item) => `${item.tickets.join(', ') || 'no ticket'} ${pr(item)}`
  const toTest = (item) =>
    `${pr(item)}: ${item.read ? (item.whatToTest ?? '**no what-to-test line**') : '**PR body not read**'}`
  const partsLeft =
    counts.ticketsWithPartsLeft === null
      ? ''
      : ` Multi-PR tickets with a part left: ${counts.ticketsWithPartsLeft}.`
  const gaps = counts.parityGaps === null ? '' : ` Parity gaps: ${counts.parityGaps}.`
  const escaped = counts.openEscapes === null ? '' : ` Open escaped defects: ${counts.openEscapes}.`
  const lines = [
    `# Release check: ${report.from}..${report.to}`,
    '',
    `${counts.tickets} tickets in ${counts.prs} PRs. Missing a what-to-test line: ${counts.missingWhatToTest}. ` +
      `Not verified live: ${counts.notVerifiedLive}. User-visible without captures: ${counts.userVisibleWithoutCaptures}. ` +
      `PR bodies not read: ${counts.unread}.${gaps}${partsLeft}${escaped}`,
    '',
    '## What to test',
    '',
    ...report.tickets.flatMap(({ id, prs }) =>
      prs.length === 1
        ? [`- **${id}** ${toTest(prs[0])}`]
        : [`- **${id}**`, ...prs.map((item) => `  - ${toTest(item)}`)]
    ),
    ...report.untracked.map((item) => `- _no ticket_ ${toTest(item)}`),
    '',
    '## Merged without live verification',
    '',
    ...report.notVerifiedLive.map((item) => {
      const { state, note } = item.verifiedLive
      const why = !item.read
        ? 'PR body not read'
        : state === 'missing'
          ? 'no live-verification line'
          : (note ?? 'not verified live')
      return `- ${head(item)}: ${why}`
    }),
    '',
    '## User-visible changes and their captures',
    '',
    ...report.userVisible.map((item) => {
      const links = item.captures.urls.map((url, index) => `[capture ${index + 1}](${url})`)
      return `- ${head(item)}: ${links.join(', ') || '**no captures**'}`
    }),
    '',
    ...renderParity(report),
    '',
    ...renderPlans(report.plans),
    '',
    ...renderEscapes(report.escapes)
  ]
  return `${lines.join('\n')}\n`
}

function renderParity({ parity, from, to }) {
  const lines = ['## Parity', '']
  if (parity === null) {
    return [...lines, `_Not checked: \`${PARITY_DOC}\` is not in ${to}._`]
  }
  const ticket = (row) => (row.ticket ? ` (${row.ticket})` : '')
  const changed = parity.changed.map(
    (row) => `- ${row.pair}, ${row.behaviour}: ${row.from ?? 'new row'} -> ${row.to}`
  )
  return [
    ...lines,
    `Each port's gaps against its original, from \`${PARITY_DOC}\`.`,
    ...parity.pairs.flatMap(({ pair, rows, gaps }) => [
      '',
      `### ${pair}: ${gaps.length} of ${rows} behaviours not fully ported`,
      '',
      ...gaps.map(
        (row) =>
          `- ${row.behaviour}: **${row.state}**${row.port.slice(row.state.length)}${ticket(row)}`
      )
    ]),
    '',
    `### Rows changed since ${from}`,
    '',
    ...(changed.length > 0 ? changed : ['_None._'])
  ]
}

function renderPlans(plans) {
  const lines = ['## Multi-PR tickets with a part left', '']
  if (plans === null) {
    return [...lines, '_Not checked: run without `--no-plane` where Orca can read Plane._']
  }
  const part = ({ id, title, state, prs, ticketStates }) => {
    const left =
      state === 'open'
        ? `**neither merged nor ticketed**${prs.length > 0 ? ` (unmerged ${prs.map((n) => `#${n}`).join(', ')})` : ''}`
        : `in ${ticketStates.map((one) => `${one.id} (${one.state ?? 'state not read'})`).join(', ')}`
    return `  - ${id} ${redact(title)}: ${left}`
  }
  return [
    ...lines,
    `${plans.planned} tickets in this release carry a split plan; ${plans.tickets.length} have a part left.`,
    '',
    ...plans.tickets.flatMap((ticket) => [
      `- **${ticket.id}** (${ticket.state ?? 'state not read'})`,
      ...ticket.parts.map(part)
    ]),
    ...plans.unread.map(({ id, error }) => `- **${id}**: **Plane not read** (${redact(error)})`)
  ]
}

/** Also printed alone by `--section escapes`, the open list a reviewer reads. */
export function renderEscapes(escapes) {
  const lines = ['## Escaped defects', '']
  if (escapes === null) {
    return [...lines, '_Not checked: run without `--no-plane` where Orca can read Plane._']
  }
  if (escapes.error) {
    return [...lines, `**Plane not read** (${redact(escapes.error)})`]
  }
  const { items, from } = escapes
  const open = items.filter((one) => one.open).length
  const closed = from ? `, ${items.length - open} filed since ${from} and closed` : ''
  const check = ({ check, readError }) => {
    if (readError) {
      return `**comments not read** (${redact(readError)})`
    }
    if (check === null) {
      return '**no check named**'
    }
    const known = check.kind ? '' : ` (**not one of ${ESCAPE_CHECKS.join(', ')}**)`
    return `missed by ${redact(check.text)}${known}`
  }
  return [
    ...lines,
    `Defects found after a release, labelled \`${ESCAPE_LABEL}\` in Plane: ${open} open${closed}.`,
    '',
    ...(items.length === 0 ? ['_None._'] : []),
    ...items.map(
      (one) =>
        `- **${one.id}** ${redact(one.title)} (${one.state ?? 'state not read'}): ${check(one)}`
    )
  ]
}

/** The release notes' list: only lines a person can follow, so no N/A and nothing missing. */
export function renderWhatToTest(report) {
  const items = new Set(report.tickets.flatMap((ticket) => ticket.prs))
  return [...items]
    .filter((item) => item.whatToTest !== null && !/^n\/?a\b/i.test(item.whatToTest))
    .map((item) => `- ${item.whatToTest} (${item.tickets.join(', ')})`)
    .join('\n')
}

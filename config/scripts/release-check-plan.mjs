// A ticket's split plan and the state of each part, from its Plane text (ORCA-1339).

const PART_LINE = /^[\s>#*-]*P(\d+[a-z]?)\b\s*(?:\*\*)?\s*(?:[:·]|-(?!>))?\s*/
const TOKEN =
  /\bP(\d+[a-z]?)\b|#(\d+)\b|\/pull\/(\d+)\b|\b([A-Z][A-Z0-9]*-\d+)\b|\b([Dd]ropped|[Ss]uperseded)\b/g

/**
 * Plane descriptions can be HTML; parts and mentions are read line by line from plain text.
 * Why no `<` stays: the lead publishes the page, so no tag may survive or be decoded back.
 */
export function plainText(text) {
  let plain = String(text ?? '').replace(/<br\s*\/?>|<\/(?:p|li|h\d|div|tr)>/gi, '\n')
  for (let previous = null; previous !== plain; ) {
    previous = plain
    plain = plain.replace(/<[^>]*>/g, '')
  }
  return plain
    .replace(/</g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

/** The parts of a plan text: its first line names a plan and each part line starts with `P<n>`. */
export function planParts(text) {
  const lines = plainText(text).split('\n')
  const first = lines.find((line) => line.trim() !== '') ?? ''
  if (!/\bplan\b/i.test(first)) {
    return []
  }
  const parts = new Map()
  for (const line of lines) {
    const match = PART_LINE.exec(line)
    if (match && !parts.has(`P${match[1]}`)) {
      const title = line.slice(match[0].length).trim()
      parts.set(`P${match[1]}`, title.length > 100 ? `${title.slice(0, 99)}…` : title)
    }
  }
  return parts.size >= 2 ? [...parts].map(([id, title]) => ({ id, title })) : []
}

/**
 * What each part is linked to, sentence by sentence: a PR or ticket belongs to the nearest part
 * named before it, so "P1 merged in #1606. P2 to P5 stay open." links only P1.
 */
export function partMentions(texts) {
  const mentions = new Map()
  const of = (id) => {
    if (!mentions.has(id)) {
      mentions.set(id, { prs: new Set(), tickets: new Set(), dropped: false })
    }
    return mentions.get(id)
  }
  for (const text of texts) {
    for (const sentence of plainText(text).split(/\n|(?<=[.;!?]["'”’)\]`]*)\s+/)) {
      let current = null
      const named = []
      for (const [, part, hash, pull, ticket, dropped] of sentence.matchAll(TOKEN)) {
        if (part) {
          current = `P${part}`
          named.push(current)
        } else if (dropped) {
          named.push(null)
        } else if (current && ticket) {
          of(current).tickets.add(ticket)
        } else if (current) {
          of(current).prs.add(Number(hash ?? pull))
        }
      }
      if (named.includes(null)) {
        for (const id of named.filter(Boolean)) {
          of(id).dropped = true
        }
      }
    }
  }
  return mentions
}

/**
 * Each part's state: `merged`, `ticketed` (linked to another ticket), `dropped`, or `open`
 * (neither merged nor ticketed). The newest plan text wins. `mergedPrs` maps each merged PR to
 * its squash subject's tickets: a fork's history holds upstream PRs with the same numbers, so a
 * PR counts as merged only when its subject names this ticket.
 */
export function planStatus({ self, texts, mergedPrs }) {
  const plan = texts.map(planParts).find((parts) => parts.length > 0) ?? []
  const mentions = partMentions(texts)
  return plan.map(({ id, title }) => {
    const linked = mentions.get(id) ?? {
      prs: new Set(),
      tickets: new Set(),
      dropped: false
    }
    const prs = [...linked.prs]
    const tickets = [...linked.tickets].filter((ticket) => ticket !== self)
    const merged = prs.filter((pr) => mergedPrs.get(pr)?.includes(self))
    const state =
      merged.length > 0
        ? 'merged'
        : tickets.length > 0
          ? 'ticketed'
          : linked.dropped
            ? 'dropped'
            : 'open'
    return { id, title, state, prs: merged.length > 0 ? merged : prs, tickets }
  })
}

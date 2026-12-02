// Reads the parts of a merged PR's body the release check reports (ORCA-1339): its
// `What to test` line, whether it was verified live, and the captures under Visual Proof.

// Why the loop and the unclosed tail: one pass over `<!<!---->--` leaves a comment behind.
function stripComments(text) {
  let previous
  let current = text
  do {
    previous = current
    current = current.replace(/<!--[\s\S]*?-->/g, '')
  } while (current !== previous)
  return current.replace(/<!--[\s\S]*$/, '')
}

/** Section text by lowercased `## ` heading, comments removed. */
function sectionsOf(body) {
  const sections = new Map()
  let current = null
  for (const line of stripComments(body).split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) {
      current = heading[1].toLowerCase()
      sections.set(current, [])
    } else if (current) {
      sections.get(current).push(line)
    }
  }
  return sections
}

const VERIFIED_LINE = /^verified live:\s*(.*)$/i
const MANUAL_BOX = /^\s*-\s*\[([ xX])\]\s*I manually tested these changes locally/m

function readWhatToTest(lines) {
  const text = lines
    .map((line) => line.trim())
    .filter((line) => line !== '' && !VERIFIED_LINE.test(line))
    .join(' ')
  return text === '' ? null : text
}

function readVerifiedLive(sections) {
  for (const line of sections.get('what to test') ?? []) {
    const match = VERIFIED_LINE.exec(line.trim())
    const value = match?.[1].trim() ?? ''
    if (/^yes\b/i.test(value)) {
      return { state: 'yes', note: null }
    }
    if (/^no\b/i.test(value)) {
      const note = value.replace(/^no\b\s*[-–—:]?\s*/i, '').trim()
      return { state: 'no', note: note === '' ? null : note }
    }
  }
  // Why the box: bodies written before the `Verified live` line still say whether someone ran it.
  const box = MANUAL_BOX.exec([...sections.values()].flat().join('\n'))
  if (box) {
    return box[1] === ' '
      ? { state: 'no', note: 'manual-test box unchecked' }
      : { state: 'yes', note: null }
  }
  return { state: 'missing', note: null }
}

const EMBED_PATTERNS = [
  /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g,
  /<(?:img|video|source)\b[^>]*\bsrc=["'](https?:\/\/[^"']+)["']/gi
]
const LINK_PATTERN = /(?<![("'])\b(https?:\/\/[^\s)>]+)|\]\((https?:\/\/[^)\s]+)\)/g
// Why: a link to the ticket or a doc under Visual Proof is not a capture of the change.
const isMediaUrl = (url) =>
  /\/user-attachments\/(assets|files)\//.test(url) ||
  /\.(png|jpe?g|gif|webp|svg|mp4|mov|webm)(\?|#|$)/i.test(url)

function readCaptures(lines) {
  const text = lines.join('\n').trim()
  if (/^n\/?a\b/i.test(text)) {
    return { na: true, urls: [] }
  }
  const urls = []
  const add = (raw) => {
    const url = raw.replace(/[.,;]+$/, '')
    if (!urls.includes(url)) {
      urls.push(url)
    }
  }
  for (const pattern of EMBED_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      add(match[1])
    }
  }
  for (const match of text.matchAll(LINK_PATTERN)) {
    const url = match[1] ?? match[2]
    if (isMediaUrl(url)) {
      add(url)
    }
  }
  return { na: false, urls }
}

/**
 * @param {string | null | undefined} body
 * @returns {{ whatToTest: string | null, verifiedLive: { state: 'yes' | 'no' | 'missing', note: string | null }, captures: { na: boolean, urls: string[] } }}
 */
export function parsePrBody(body) {
  const sections = sectionsOf(body ?? '')
  return {
    whatToTest: readWhatToTest(sections.get('what to test') ?? []),
    verifiedLive: readVerifiedLive(sections),
    captures: readCaptures(sections.get('visual proof') ?? [])
  }
}

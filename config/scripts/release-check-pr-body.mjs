// A merged PR body's What to test line, live verification and captures (ORCA-1339).

// Why until none is left: one pass over a nested `<!<!-- -->--` leaves a comment behind.
function stripComments(text) {
  while (text.includes('<!--')) {
    text = text.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
  }
  return text
}

function sectionsOf(body) {
  const sections = new Map()
  let current = null
  for (const line of stripComments(body).split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) {
      sections.set((current = heading[1].toLowerCase()), [])
    } else if (current) {
      sections.get(current).push(line)
    }
  }
  return sections
}

const VERIFIED_LINE = /^verified live:\s*(.*)$/i
const PARITY_LINE = /^parity:/i
const MANUAL_BOX = /^\s*-\s*\[([ xX])\]\s*I manually tested these changes locally/m

function readVerifiedLive(sections) {
  for (const line of sections.get('what to test') ?? []) {
    const value = VERIFIED_LINE.exec(line.trim())?.[1].trim() ?? ''
    if (/^yes\b/i.test(value)) {
      return { state: 'yes', note: null }
    }
    if (/^no\b/i.test(value)) {
      return { state: 'no', note: value.replace(/^no\b\s*[-–—:]?\s*/i, '') || null }
    }
  }
  // Why the box: bodies written before the `Verified live` line still say whether someone ran it.
  const box = MANUAL_BOX.exec([...sections.values()].flat().join('\n'))
  if (!box) {
    return { state: 'missing', note: null }
  }
  return box[1] === ' '
    ? { state: 'no', note: 'manual-test box unchecked' }
    : { state: 'yes', note: null }
}

// Embedded images and img/video src always count; a bare or linked URL only when it is media,
// since a link to the ticket or a doc is not a capture.
const URLS =
  /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)|\bsrc=["'](https?:\/\/[^"']+)|(https?:\/\/[^\s)"'>]+)/gi
const MEDIA =
  /\/user-attachments\/(assets|files)\/|\.(png|jpe?g|gif|webp|svg|mp4|mov|webm)(\?|#|$)/i

function readCaptures(lines) {
  const text = lines.join('\n').trim()
  if (/^n\/?a\b/i.test(text)) {
    return { na: true, urls: [] }
  }
  const urls = new Set()
  for (const [, image, src, bare] of text.matchAll(URLS)) {
    const url = (image ?? src ?? bare).replace(/[.,;]+$/, '')
    if (!bare || MEDIA.test(url)) {
      urls.add(url)
    }
  }
  return { na: false, urls: [...urls] }
}

export function parsePrBody(body) {
  const sections = sectionsOf(body ?? '')
  const whatToTest = (sections.get('what to test') ?? [])
    .map((line) => line.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, ''))
    .filter((line) => line !== '' && !VERIFIED_LINE.test(line) && !PARITY_LINE.test(line))
    .join(' ')
  return {
    whatToTest: whatToTest || null,
    verifiedLive: readVerifiedLive(sections),
    captures: readCaptures(sections.get('visual proof') ?? [])
  }
}

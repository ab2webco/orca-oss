// A stand-in for Codex 0.177.4 on "Hooks need review": prints the bytes the real one printed, then
// answers the keys the dialog reads (digit, ↑/↓, Enter), so a spec can drive it from the chat card.
// Why only those keys: Codex reads the terminal's replies to its own queries (focus, DA, cursor,
// colors) without repainting; a stand-in repainting on them made the spec flaky (ORCA-1734).
const { readFileSync, appendFileSync } = require('node:fs')
const path = require('node:path')

const fixture = JSON.parse(
  readFileSync(
    path.join(
      __dirname,
      '../../../../src/main/runtime/__fixtures__/codex-hooks-review-0.177.4.json'
    ),
    'utf8'
  )
)
const log = process.argv[2]
const CHOICES = [
  'Review hooks',
  'Trust all and continue',
  "Continue without trusting (hooks won't run)"
]
let selected = 0

// Why positioned rows: Codex paints each row at its own cell, never with CR/LF after a clear, and the
// real bytes above only redraw the cells that changed, so they alone leave the dialog unreadable.
function paint(rows) {
  process.stdout.write(
    `\x1b[?2026h\x1b[1;1H\x1b[J${rows.map((row, index) => `\x1b[${index + 2};1H${row}`).join('')}\x1b[?2026l`
  )
}

function drawDialog() {
  paint([
    '  Hooks need review',
    '  2 hooks are new or changed.',
    '  Hooks can run outside the sandbox after you trust them.',
    '',
    ...CHOICES.map((label, index) => `${index === selected ? '›' : ' '} ${index + 1}. ${label}`),
    '',
    '  enter confirm · esc skip'
  ])
}

process.stdin.setRawMode(true)
process.stdin.resume()
process.stdout.write(fixture.hooksReview)
drawDialog()
// The choice a key moves to, or null for input the dialog does not read.
function selectionFor(keys) {
  if (keys === '\x1b[B') {
    return Math.min(CHOICES.length - 1, selected + 1)
  }
  if (keys === '\x1b[A') {
    return Math.max(0, selected - 1)
  }
  return /^[1-3]$/.test(keys) ? Number(keys) - 1 : null
}

process.stdin.on('data', (data) => {
  const keys = data.toString('utf8')
  appendFileSync(log, `${JSON.stringify(keys)}\n`)
  if (keys === '\r') {
    appendFileSync(log, `chose ${CHOICES[selected]}\n`)
    paint(['› Ask Codex to do anything', '', '  ? for shortcuts'])
    return
  }
  const next = selectionFor(keys)
  if (next !== null) {
    selected = next
    drawDialog()
  }
})

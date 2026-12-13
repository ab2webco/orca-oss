// A stand-in for Codex 0.177.4 on "Hooks need review": prints the bytes the real one printed, then
// answers the keys the dialog reads (digit, ↑/↓, Enter), so a spec can drive it from the chat card.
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

function drawDialog() {
  const rows = CHOICES.map(
    (label, index) => `${index === selected ? '›' : ' '} ${index + 1}. ${label}`
  )
  process.stdout.write(
    [
      '\x1b[H\x1b[2J',
      '  Hooks need review',
      '  2 hooks are new or changed.',
      '  Hooks can run outside the sandbox after you trust them.',
      '',
      ...rows,
      '',
      '  enter confirm · esc skip'
    ].join('\r\n')
  )
}

process.stdin.setRawMode(true)
process.stdin.resume()
process.stdout.write(fixture.hooksReview)
process.stdin.on('data', (data) => {
  const keys = data.toString('utf8')
  appendFileSync(log, `${JSON.stringify(keys)}\n`)
  if (keys === '\x1b[B') {
    selected = Math.min(CHOICES.length - 1, selected + 1)
  } else if (keys === '\x1b[A') {
    selected = Math.max(0, selected - 1)
  } else if (/^[1-3]$/.test(keys)) {
    selected = Number(keys) - 1
  } else if (keys === '\r') {
    appendFileSync(log, `chose ${CHOICES[selected]}\n`)
    process.stdout.write('\x1b[H\x1b[2J› Ask Codex to do anything\r\n\r\n  ? for shortcuts')
    return
  }
  drawDialog()
})

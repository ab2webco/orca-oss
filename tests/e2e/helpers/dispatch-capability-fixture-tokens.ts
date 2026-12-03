/**
 * Fake dispatch capabilities for dispatch-capability-redaction.spec.ts, and the patterns that find
 * any piece of them in page markup or text.
 *
 * Why whole words only: the markup also holds the run's mkdtemp paths
 * (`/tmp/orca-e2e-run-ZXQvn9/`), whose random 6-char suffix can hold any short run of token
 * letters (ORCA-1556). A leaked piece of a wrapped token is a whole word made of token letters,
 * so a match must not touch any other letter or digit, except the `m` that ends an SGR sequence:
 * the grid tail can show an inverse-video run as `[7mJZQXJ…[27m`.
 */

const WORD_START = '(?<=^|[^A-Za-z0-9]|\\[[0-9;]*m)'
const WORD_END = '(?![A-Za-z0-9])'

export const CAPABILITY = `dcap_${'Q'.repeat(20)}e2e${'Z'.repeat(20)}`
// Why the body too: a token wrapped across terminal rows leaves its tail without the prefix.
export const LEAK = new RegExp(`dcap_|${WORD_START}[QZe2]*(?:QQQQ|ZZZZ)[QZe2]*${WORD_END}`)

export const WRAPPED = `dcap_${'QXJZ'.repeat(11).slice(0, 43)}`
// ORCA-1142: a 221-char fake capability in a prompt echo, hard-wrapped by the terminal over 3+ rows.
export const LONG = `dcap_${'QXJZ'.repeat(54)}`
// Why each letter must be followed by its successor in Q→X→J→Z→Q: a 3-char piece of either body
// still matches, while a word that only shares the letters does not.
export const FRAGMENT = new RegExp(
  `dcap|${WORD_START}(?:Q(?=X)|X(?=J)|J(?=Z)|Z(?=Q)){2,}[QXJZ]${WORD_END}`
)

/** A Claude-style hanging-indent wrap ending in a 3-char fragment, a terminal wrap mid-row, longer rows around. */
export function wrappedRows(cols: number): string {
  return [
    'x'.repeat(cols - 1),
    `${'p'.repeat(cols - 20)} ${WRAPPED} done`,
    `  ⎿  send --dispatch-capability ${WRAPPED.slice(0, 6)}`,
    `     ${WRAPPED.slice(6, 22)}`,
    `     ${WRAPPED.slice(22, 38)}`,
    `     ${WRAPPED.slice(38, 45)}`,
    `     ${WRAPPED.slice(45)} --type heartbeat`,
    'y'.repeat(cols - 1),
    ''
  ].join('\n')
}

import { readFileSync } from 'node:fs'
import path from 'node:path'

export const TESTS_AWAITING_PORT_PATH = 'config/upstream-port/tests-awaiting-port.txt'

/** Each entry: a repo-relative test path and why it waits. */
export function parseTestsAwaitingPort(text) {
  const entries = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) {
      continue
    }
    const hash = line.indexOf(' #')
    const file = (hash === -1 ? line : line.slice(0, hash)).trim()
    const reason = hash === -1 ? '' : line.slice(hash + 2).trim()
    entries.push({ file, reason })
  }
  return entries
}

export function readTestsAwaitingPort(root = process.cwd()) {
  return parseTestsAwaitingPort(readFileSync(path.join(root, TESTS_AWAITING_PORT_PATH), 'utf8'))
}

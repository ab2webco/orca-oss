import type { EngineInterface } from 'claude-code'

import { ticketIssueArgvOf } from './game-config'
import { runCli } from './orca-cli-run'

// What the steward's judge knows of the member's ticket (ORCA-1602): its title from the brief the
// lead sent, which every host receives, and its title and description from the tracker when the
// host's Orca can read it.

export type StewardTicketText = { title: string; description: string }

const TASK_MARKER = '=== TASK ==='
const BRIEF_TICKET = /\b([A-Za-z][A-Za-z0-9_]*-\d+)\b\s*[:–—-]\s*(\S.*)$/
const TITLE_CHARS = 300
const DESCRIPTION_CHARS = 1500

const oneLine = (text: string, max: number): string =>
  text.replace(/\s+/g, ' ').trim().slice(0, max)

/** The ticket and title a dispatch brief names first in its TASK block (`Work on ORCA-7: Fix it`). */
export function stewardBriefTicketOf(text: string): { ticket: string; title: string } | null {
  const at = text.indexOf(TASK_MARKER)
  if (at === -1) {
    return null
  }
  const line = text
    .slice(at + TASK_MARKER.length)
    .split('\n')
    .map((one) => one.trim())
    .find((one) => one !== '')
  const named = line === undefined ? null : BRIEF_TICKET.exec(line)
  const [ticket, title] = [named?.[1], oneLine(named?.[2] ?? '', TITLE_CHARS)]
  return ticket === undefined || title === '' ? null : { ticket: ticket.toUpperCase(), title }
}

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')

/** A tracker's `issue --json` answer: Plane's `workItem` or Linear's `issue`; null when it failed. */
export function stewardTrackerTicketOf(stdout: string): StewardTicketText | null {
  let raw: unknown
  try {
    raw = JSON.parse(stdout)
  } catch {
    return null
  }
  const result: unknown = typeof raw === 'object' && raw ? Reflect.get(raw, 'result') : null
  if (typeof result !== 'object' || result === null) {
    return null
  }
  const item: unknown = Reflect.get(result, 'workItem') ?? Reflect.get(result, 'issue')
  if (typeof item !== 'object' || item === null) {
    return null
  }
  const title = oneLine(textOf(Reflect.get(item, 'title')), TITLE_CHARS)
  const description = textOf(Reflect.get(item, 'description')).trim().slice(0, DESCRIPTION_CHARS)
  return title === '' ? null : { title, description }
}

/** Asks the host's Orca for the ticket, Plane first then Linear; null when neither answers it. */
export async function readStewardTrackerTicket(
  $: EngineInterface,
  ticket: string
): Promise<StewardTicketText | null> {
  const cli = await $.env.get('ORCA_GAME_CLI').catch(() => undefined)
  for (const tracker of ['plane', 'linear'] as const) {
    const out = await runCli($, ticketIssueArgvOf(cli, tracker, ticket))
    const read = out?.exitCode === 0 ? stewardTrackerTicketOf(out.stdout) : null
    if (read !== null) {
      return read
    }
  }
  return null
}

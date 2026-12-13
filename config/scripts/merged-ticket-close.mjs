// Moves to Done each In Progress ticket a merged PR's `Fixes ORCA-<n>` line delivered (ORCA-1020).
// The coordinator sweep pipes its GitHub, board and terminal reads in as JSON on stdin and prints the
// `board-closed:… | board-drift:…` part of its line, so this adds no GitHub call of its own.
import { execFile } from 'node:child_process'
import { readAll, unfinishedPlans } from './release-check-plane.mjs'
import { isMainModule } from './merged-worktree-close.mjs'
import { readStdinText } from './read-stdin-text.mjs'

export const PROJECT_ID = 'e665c0d5-22e7-495e-9ecf-3effee3ae370'
const TICKET = /\bORCA-\d+\b/gi
// Why only `Fixes` at a line start: a `Part of` or `Refs` PR once closed ORCA-792, 686 and 775 early.
const FIXES_LINE = /^[\s>*-]*Fixes:?\s+(ORCA-\d+(?:\s*(?:,|&|\band\b)\s*ORCA-\d+)*)/i
// Why: #1688 said `Fixes ORCA-1182 (part B of 2). Do not close the ticket on merge.`
const PARTIAL_FIXES = /\bpart\s+\w+\s+of\s+\w+\b|\bdo\s+not\s+close\b|\bdon['’]t\s+close\b/i
// The newest comment that opens with one of these decides; `Keep open:` holds the ticket.
const HOLD_LINE = /^\s*(keep open|close)\s*:/i
// Same window as the merged-worktree closer: a pane that printed in the last 10 minutes is working.
const ACTIVE_TERMINAL_MS = 10 * 60_000
// Why a floor: merges before the sweep could close left tickets that people kept open in prose
// (ORCA-698, ORCA-1570); those stay reported, never closed.
export const CLOSES_MERGES_FROM = '2026-12-06T00:00:00Z'

const ids = (text) => [
  ...new Set((String(text ?? '').match(TICKET) ?? []).map((id) => id.toUpperCase()))
]

/** `{ id, line }` for each ticket a PR body's `Fixes ORCA-<n>` lines name. */
export function fixesLines(body) {
  const found = []
  for (const line of String(body ?? '').split(/\r?\n/)) {
    const match = FIXES_LINE.exec(line)
    if (match) {
      for (const id of ids(match[1])) {
        found.push({ id, line: line.trim() })
      }
    }
  }
  return found
}

/** The first line of the newest `Keep open:` comment, unless a newer `Close:` comment lifted it. */
export function keepOpenLine(commentsNewestFirst) {
  for (const body of commentsNewestFirst) {
    const first =
      String(body ?? '')
        .split(/\r?\n/)
        .find((line) => line.trim() !== '') ?? ''
    const match = HOLD_LINE.exec(first)
    if (match) {
      return match[1].toLowerCase() === 'keep open' ? first.trim() : null
    }
  }
  return null
}

const namesTicket = (text, id) => new RegExp(`\\b${id}\\b`, 'i').test(String(text ?? ''))

function liveMember(id, terminals, now) {
  return terminals.some(
    (terminal) =>
      terminal.liveness === 'running' &&
      now - Number(terminal.lastOutputAt) <= ACTIVE_TERMINAL_MS &&
      (namesTicket(terminal.branch, id) || namesTicket(terminal.worktreePath, id))
  )
}

/**
 * In Progress tickets a merged PR names, each with what the sweep may do: `fix` (the newest merged
 * PR whose body says `Fixes <id>`) or a `skip` reason that needs no Plane read.
 */
export function candidates({ inProgress, merged, open, terminals, now }) {
  const newestFirst = [...merged].sort((a, b) =>
    String(b.mergedAt ?? '').localeCompare(String(a.mergedAt ?? ''))
  )
  const result = []
  // Why the filter: the board's JSON also holds the project's own `identifier`, a bare `ORCA`.
  const tickets = inProgress.flatMap((one) => (/^ORCA-\d+$/i.test(one) ? [one.toUpperCase()] : []))
  for (const id of new Set(tickets)) {
    const named = newestFirst.filter(
      (pr) => namesTicket(pr.title, id) || fixesLines(pr.body).some((fix) => fix.id === id)
    )
    if (named.length === 0) {
      continue
    }
    const fixer = named.find((pr) => fixesLines(pr.body).some((fix) => fix.id === id))
    const openPr = open.find(
      (pr) => namesTicket(pr.title, id) || fixesLines(pr.body).some((fix) => fix.id === id)
    )
    const skip = !fixer
      ? 'no-fixes-line'
      : PARTIAL_FIXES.test(fixesLines(fixer.body).find((fix) => fix.id === id).line)
        ? 'partial-fixes'
        : !(Date.parse(fixer.mergedAt) >= Date.parse(CLOSES_MERGES_FROM))
          ? 'merged-before-sweep'
          : openPr
            ? `open-pr#${openPr.number}`
            : liveMember(id, terminals, now)
              ? 'live-member'
              : null
    result.push({
      id,
      skip,
      fix: fixer && {
        pr: fixer.number,
        mergedAt: fixer.mergedAt,
        sha: String(fixer.mergeCommit?.oid ?? '').slice(0, 10),
        line: fixesLines(fixer.body).find((fix) => fix.id === id).line
      }
    })
  }
  return result
}

export function closeComment({ pr, sha, line }) {
  return (
    `Done by the coordinator sweep: #${pr} merged as ${sha}, and its body says "${line}". ` +
    'If this close is wrong, move the ticket back to In Progress: a ticket changed after its merge is never closed again.'
  )
}

/** Runs the sweep's close pass and returns the `board-closed:… | board-drift:…` fragment. */
export async function closeMergedTickets({ input, runOrca, now = Date.now(), sleep }) {
  const merged = input.merged ?? []
  const found = candidates({
    inProgress: input.inProgress ?? [],
    merged,
    open: input.open ?? [],
    terminals: input.terminals ?? [],
    now
  })
  const drift = found.filter((one) => one.skip).map((one) => `${one.id}(${one.skip})`)
  const ready = found.filter((one) => !one.skip)
  const closed = []
  if (ready.length > 0) {
    const tickets = await readAll(
      ready.map((one) => one.id),
      runOrca,
      4,
      sleep
    )
    const mergedPrs = new Map(merged.map((pr) => [pr.number, ids(pr.title)]))
    const plans = await unfinishedPlans({
      ids: ready.map((one) => one.id),
      mergedPrs,
      runOrca,
      sleep,
      tickets
    })
    for (const one of ready) {
      const read = tickets.get(one.id)
      const plan = plans.tickets.find((ticket) => ticket.id === one.id)
      // Why the description is dropped: only a comment can hold a ticket open.
      const held = read.error ? null : keepOpenLine(read.texts.slice(0, -1))
      // Why updatedAt: Plane's CLI has no state history, and any later comment, reopen or move
      // bumps it, so a ticket touched after the merge is a person's call, not the sweep's.
      const updated = read.error ? Number.NaN : Date.parse(read.updatedAt)
      const skip = read.error
        ? 'plane-unread'
        : Number.isNaN(updated)
          ? 'state-time-unread'
          : updated > Date.parse(one.fix.mergedAt)
            ? 'changed-after-merge'
            : held
              ? 'keep-open'
              : plan
                ? `plan-${plan.parts.map((part) => part.id).join('-')}-left`
                : null
      if (skip) {
        drift.push(`${one.id}(${skip})`)
        continue
      }
      try {
        await runOrca([
          'plane',
          'status',
          'set',
          '--id',
          one.id,
          '--project',
          PROJECT_ID,
          '--to',
          'Done'
        ])
      } catch (error) {
        // Why named apart: the close gate (ORCA-1667) refused, so the ticket still has live work.
        const gated = /Orca will not move/.test(String(error?.message ?? ''))
        drift.push(`${one.id}(${gated ? 'close-gate' : 'move-failed'})`)
        continue
      }
      closed.push(`${one.id}(#${one.fix.pr})`)
      // Why after the move: a comment on a ticket left In Progress would repeat every tick.
      await runOrca([
        'plane',
        'comment',
        'add',
        '--id',
        one.id,
        '--project',
        PROJECT_ID,
        '--body',
        closeComment(one.fix)
      ]).catch(() => {})
    }
  }
  return `board-closed:${closed.join(',') || 'none'} | board-drift:${drift.join(',') || 'none'}`
}

function orcaRunner(command) {
  return (args) =>
    new Promise((resolve, reject) => {
      execFile(command, args, { encoding: 'utf8', timeout: 60_000 }, (error, stdout) =>
        error ? reject(error) : resolve(stdout)
      )
    })
}

if (isMainModule(process.argv[1], import.meta.filename)) {
  // Why not orcaCliCommand: its fallback is bare `orca`, the GNOME screen reader on Linux; the sweep
  // passes the CLI orca_cli.py resolved.
  const command = process.env.ORCA_CLI_COMMAND
  if (!command) {
    process.stdout.write('board-closed:? | board-drift:?\n')
  } else {
    const input = JSON.parse(await readStdinText())
    const line = await closeMergedTickets({ input, runOrca: orcaRunner(command) })
    process.stdout.write(`${line}\n`)
  }
}

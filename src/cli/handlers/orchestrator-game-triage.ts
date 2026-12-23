import { isAbsolute, join } from 'node:path'
import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { readCallerGameState } from './orchestrator-game-launch'
import {
  findGameReviewAuthor,
  gameReviewBranchReadsOf,
  gameReviewTargetOf
} from './orchestrator-game-review-author'
import { postGameTicketNote } from './orchestrator-game-ticket-note'
import { ticketOfMember } from '../../shared/orchestrator-game-fleet-verbs'
import {
  sameGameReviewHead,
  type GameReviewRecord
} from '../../shared/orchestrator-game-review-gate'
import {
  gameTriageSettles,
  parseGameReviewTriage,
  renderGameReviewTriageNote
} from '../../shared/orchestrator-game-review-triage'
import { readNodeFileWithinLimit } from '../../shared/node-bounded-file-reader'

const TRIAGE_FILE_MAX_BYTES = 256 * 1024

/** Reads the triage file `--file` names, relative to the caller's directory. */
export type GameTriageFileReader = (path: string) => Promise<string>

const readTriageFile: GameTriageFileReader = async (path) =>
  (await readNodeFileWithinLimit(path, TRIAGE_FILE_MAX_BYTES)).buffer.toString('utf8')

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

async function triageOf(
  flags: Map<string, string | boolean>,
  cwd: string,
  read: GameTriageFileReader
) {
  const file = flags.get('file')
  if (typeof file !== 'string' || file.trim() === '') {
    throw new RuntimeClientError('invalid_argument', 'Name the triage file with --file <path>.')
  }
  const path = isAbsolute(file) ? file : join(cwd, file)
  try {
    return parseGameReviewTriage(JSON.parse(await read(path)))
  } catch (error) {
    throw new RuntimeClientError('invalid_argument', `${file}: ${messageOf(error)}.`)
  }
}

/** `orca game triage <ticket|PR> --file <triage.json>`: the lead's decision on each Codex finding (ORCA-1600). */
export function gameTriageHandlers(
  read: GameTriageFileReader = readTriageFile
): Record<string, CommandHandler> {
  return {
    'game triage': async ({ flags, client, cwd, json }) => {
      const triage = await triageOf(flags, cwd, read)
      const target = gameReviewTargetOf(flags.get('target'))
      const response = await readCallerGameState(client)
      const state = response.result
      const author = await findGameReviewAuthor(state, target, gameReviewBranchReadsOf(client))
      const { url, number, headSha } = author.review
      if (!headSha) {
        throw new RuntimeClientError(
          'invalid_argument',
          `Orca has not read the head of PR #${number} yet, so the triage could not be bound to it; try again in a minute.`
        )
      }
      // Why: a triage binds to the head its review read; after a push it answers for code no one reviewed.
      if (triage.headSha && !sameGameReviewHead(triage.headSha, headSha)) {
        throw new RuntimeClientError(
          'invalid_argument',
          `The triage is for ${triage.headSha}, but PR #${number} is at ${headSha} now; review the new head with game review ${number} --codex.`
        )
      }
      const { findings } = triage
      const { result } = await client.call<{ record: GameReviewRecord }>('game.reviewTriage', {
        url,
        headSha,
        findings
      })
      const ticket = ticketOfMember(author) as string
      const note = await postGameTicketNote(
        { client, cwd },
        state,
        ticket,
        renderGameReviewTriageNote({ number, headSha, findings })
      )
      const settles = gameTriageSettles(result.record.triage, result.record.counts)
      const accepted = findings.filter((one) => one.decision === 'accept').map((one) => one.id)
      const gate = settles
        ? 'Its Codex findings no longer hold the PR at this head.'
        : `${accepted.join(', ')} accepted: the author fixes ${accepted.length === 1 ? 'it' : 'them'} and pushes, and the new head needs a new review.`
      const recorded = note.posted
        ? `Recorded on ${ticket}.`
        : `Not recorded on ${ticket} (${note.reason}); record it there yourself.`
      printResult(
        {
          ...response,
          result: { triage: { url, number, headSha, findings, settles }, recorded: note.posted }
        },
        json,
        () =>
          `Triaged ${findings.length} Codex finding(s) of PR #${number} at ${headSha} for ${ticket}. ${gate} ${recorded}`
      )
    }
  }
}

export const ORCHESTRATOR_GAME_TRIAGE_HANDLERS = gameTriageHandlers()

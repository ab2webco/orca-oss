import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  GAME_PROOF_ARTIFACT,
  GAME_PROOF_CHECK_NAME,
  GameProofRecordSchema,
  type GameProofRecord
} from '../../shared/orchestrator-game-red-check'
import { sameGameReviewHead } from '../../shared/orchestrator-game-review-gate'

/** Runs gh with these arguments against the PR's host and returns its stdout. */
export type GameRedCheckGh = (args: string[]) => Promise<string>

/** owner/repo and number of a GitHub pull request URL, on github.com or an Enterprise host. */
export function gameRedCheckPrOf(url: string): { host: string; repo: string; number: number } {
  const match = /^https?:\/\/([^/]+)\/([^/]+\/[^/]+)\/pull\/(\d+)(?:[/?#].*)?$/i.exec(url.trim())
  if (!match) {
    throw new Error(`${url} is not a GitHub pull request URL; the red check reads GitHub Actions.`)
  }
  return { host: match[1]!.toLowerCase(), repo: match[2]!, number: Number(match[3]) }
}

type CheckRun = { id: number; status: string; details_url: string | null }

/**
 * The fix PR proof record CI wrote for the PR's current head, from its run's artifact: never a
 * result computed in a member's worktree (ORCA-1596). Three gh calls.
 */
export async function fetchGameRedCheck(
  url: string,
  gh: GameRedCheckGh
): Promise<{ headSha: string; runId: number; runUrl: string; proof: GameProofRecord }> {
  const { repo, number } = gameRedCheckPrOf(url)
  const headSha = (await gh(['api', `repos/${repo}/pulls/${number}`, '--jq', '.head.sha'])).trim()
  const check = encodeURIComponent(GAME_PROOF_CHECK_NAME)
  const runs = JSON.parse(
    await gh([
      'api',
      `repos/${repo}/commits/${headSha}/check-runs?check_name=${check}`,
      '--jq',
      '[.check_runs[] | {id, status, details_url}]'
    ])
  ) as CheckRun[]
  const newest = runs.sort((a, b) => b.id - a.id)[0]
  const head = headSha.slice(0, 10)
  if (!newest) {
    throw new Error(`no "${GAME_PROOF_CHECK_NAME}" check has run on ${head} yet`)
  }
  if (newest.status !== 'completed') {
    throw new Error(
      `"${GAME_PROOF_CHECK_NAME}" is still ${newest.status} on ${head}; try again when it finishes`
    )
  }
  const runId = Number(/\/actions\/runs\/(\d+)/.exec(newest.details_url ?? '')?.[1])
  if (!Number.isInteger(runId) || runId <= 0) {
    throw new Error(`the "${GAME_PROOF_CHECK_NAME}" check on ${head} names no Actions run`)
  }
  const dir = await mkdtemp(join(tmpdir(), 'orca-red-check-'))
  try {
    try {
      await gh(['run', 'download', String(runId), '-R', repo, '-n', GAME_PROOF_ARTIFACT, '-D', dir])
    } catch {
      throw new Error(
        `run ${runId} on ${head} has no ${GAME_PROOF_ARTIFACT} artifact: the PR changes no vitest file, or its CI predates ORCA-1596`
      )
    }
    const proof = GameProofRecordSchema.parse(
      JSON.parse(await readFile(join(dir, `${GAME_PROOF_ARTIFACT}.json`), 'utf8'))
    )
    if (!sameGameReviewHead(proof.headSha, headSha)) {
      throw new Error(
        `run ${runId} recorded ${proof.headSha.slice(0, 10)}, not the PR head ${head}`
      )
    }
    const runUrl = newest.details_url!.replace(/\/job\/\d+.*$/, '')
    return { headSha, runId, runUrl, proof }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

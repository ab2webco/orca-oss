import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const GIT_TIMEOUT_MS = 60_000
const GIT_MAX_BUFFER = 16 * 1024 * 1024
const DEFAULT_BASE = 'refs/remotes/origin/main'

/** The files a PR changes against its merge base, read where the lead runs (ORCA-1600). */
export type GamePrFilesReader = (args: {
  cwd: string
  /** The ref that fetches the PR's head from origin; absent when only the head sha is known. */
  ref: string | undefined
  headSha: string
}) => Promise<string[]>

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', args, {
    cwd,
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: GIT_MAX_BUFFER,
    windowsHide: true
  })
  return stdout
}

// Why origin/HEAD: it names the default branch a PR merges into; a clone made without it gets main.
async function baseRefOf(cwd: string): Promise<string> {
  const head = await git(cwd, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']).then(
    (out) => out.trim(),
    () => ''
  )
  return head || DEFAULT_BASE
}

/** Git, not the host's API: it spends no share of the team's GitHub budget and reads any provider. */
export const readGamePrFiles: GamePrFilesReader = async ({ cwd, ref, headSha }) => {
  const base = await baseRefOf(cwd)
  // Why the base branch by name too: git then refreshes origin's copy, so the merge base is current.
  const branch = base.replace(/^refs\/remotes\/origin\//, '')
  await git(cwd, ['fetch', '--quiet', '--no-tags', 'origin', ...(ref ? [ref] : []), branch])
  const out = await git(cwd, ['diff', '--name-only', '-z', `${base}...${headSha}`])
  return out.split('\0').filter(Boolean)
}

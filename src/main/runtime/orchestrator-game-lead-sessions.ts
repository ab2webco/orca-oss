import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { recognizeAgentProcess } from '../../shared/agent-process-recognition'
import { isShellProcess } from '../../shared/shell-process-detection'
import type {
  GameLeadReopenAccountWhy,
  GameLeadResumeFailure
} from '../../shared/game-lead-resume-failure'
import { CLAUDE_RESUME_SESSION_MISSING_MESSAGE } from '../claude-accounts/claude-resume-launch-account'
import { OWN_CLAUDE_LOGIN_LABEL } from './orchestrator-game-lead-account'
import type { GameLeadSession } from './orchestrator-game-leads'
import type { GameStoreNaming } from './orchestrator-game-store-names'

const sessionOf = (value: unknown): GameLeadSession | null => {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const { sessionId, agentArgs, worktreeId, accountId, transcriptPath } = value as Record<
    string,
    unknown
  >
  // Why a missing account is valid: records kept before leads named their account have none.
  if (
    typeof sessionId !== 'string' ||
    sessionId === '' ||
    typeof worktreeId !== 'string' ||
    (agentArgs !== null && typeof agentArgs !== 'string') ||
    (accountId !== undefined && accountId !== null && typeof accountId !== 'string')
  ) {
    return null
  }
  return {
    sessionId,
    agentArgs,
    worktreeId,
    accountId: accountId ?? null,
    ...(typeof transcriptPath === 'string' && transcriptPath !== '' ? { transcriptPath } : {})
  }
}

const AGENT_TEAMS_WRAPPER = /(?:^|[\s'"])claude-teams(?=[\s'"]|$)/
const TEAMMATE_MODE = /(?:^|\s)--teammate-mode(?:=|\s+)(auto|in-process)(?=\s|$)/

/**
 * The args that reopen a lead with its game. Why the teammate mode: a `--resume` launch without one
 * starts as plain Claude, and the game only loads into an Agent Teams pane.
 */
export const leadResumeArgsOf = (
  launch: { agentCommand?: string; agentArgs: string } | null
): string | null => {
  const args = launch?.agentArgs.trim() ?? ''
  const command = launch?.agentCommand ?? ''
  // Why the wrapper: `orca claude-teams` adds `--teammate-mode auto` itself, so its command never shows it.
  const mode =
    TEAMMATE_MODE.exec(command)?.[1] ?? (AGENT_TEAMS_WRAPPER.test(command) ? 'auto' : undefined)
  const resumeArgs = mode && !TEAMMATE_MODE.test(args) ? `--teammate-mode ${mode} ${args}` : args
  return resumeArgs.trim() || null
}

// Why: native Claude runs as `~/.local/share/claude/versions/<version>`, which the kernel names the pane's foreground.
const NATIVE_CLAUDE_BINARY = /^\d+\.\d+\.\d+$/

/** What a reopened lead's pane runs. Why `starting`: a new pane shows `login`, then its shell, then Claude. */
export const resumedPaneStateOf = (foreground: string | null): 'running' | 'shell' | 'starting' => {
  if (foreground === null) {
    return 'starting'
  }
  if (
    recognizeAgentProcess(foreground)?.agent === 'claude' ||
    NATIVE_CLAUDE_BINARY.test(foreground)
  ) {
    return 'running'
  }
  return isShellProcess(foreground) ? 'shell' : 'starting'
}

/** What a lead's pane runs. Why the wrapper: `orca claude-teams` stays in front of the Claude it starts. */
export const leadPaneStateOf = (foreground: string | null): 'running' | 'shell' | 'starting' => {
  const agent = foreground === null ? undefined : recognizeAgentProcess(foreground)?.agent
  return agent === 'claude-agent-teams' ? 'running' : resumedPaneStateOf(foreground)
}

/**
 * Whether a reopened lead took. Why wait: the terminal spawns before Claude reads the conversation, and
 * a missing one makes Claude exit to the shell within seconds. The pane starts at its shell too, so only
 * a shell after Claude ran is `exited`; Claude still up after `settleMs`, or at the deadline, counts.
 * Why `not-started` apart: a pane where Claude never showed has no refusal to quote (ORCA-1686).
 */
export const awaitResumedLead = async (args: {
  read: () => Promise<'session' | 'running' | 'shell' | 'starting'>
  timeoutMs: number
  settleMs: number
  intervalMs: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}): Promise<'resumed' | 'exited' | 'not-started'> => {
  const now = args.now ?? Date.now
  const sleep = args.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  const deadline = now() + args.timeoutMs
  let ranSince: number | null = null
  for (;;) {
    const seen = await args.read()
    if (seen === 'session') {
      return 'resumed'
    }
    if (seen === 'shell' && ranSince !== null) {
      return 'exited'
    }
    if (seen === 'running') {
      ranSince ??= now()
    }
    if (ranSince !== null && now() - ranSince >= args.settleMs) {
      return 'resumed'
    }
    if (now() >= deadline) {
      return ranSince === null ? 'not-started' : 'resumed'
    }
    await sleep(args.intervalMs)
  }
}

const MISSING_CONVERSATION = /no conversation found/i
// Why: the shell's own startup chatter (nvm announcing a .nvmrc) is no word of Claude's.
const SHELL_NOISE = /^(?:Found '.*\.nvmrc'|Now using node |Using node |Resolving node |nvm )/i

/** A reopen that did not take, carrying why, so the RPC can hand a client the typed reason. */
export class ClaudeResumeFailedError extends Error {
  constructor(readonly failure: GameLeadResumeFailure) {
    super(resumeFailureMessageOf(failure))
    this.name = 'ClaudeResumeFailedError'
  }
}

/** Why the pane's own words: Claude prints why it refused, e.g. a conversation its account's store lacks. */
export const resumeFailureOf = (args: {
  outcome: 'exited' | 'not-started'
  output: readonly string[]
  account: string | null
  accountWhy?: GameLeadReopenAccountWhy
  exitCode?: number
}): GameLeadResumeFailure => {
  const why = args.accountWhy ? { accountWhy: args.accountWhy } : {}
  // Why nothing quoted when Claude never started: the pane holds only the shell's own lines.
  if (args.outcome === 'not-started') {
    return { kind: 'not-started', account: args.account, said: null, ...why }
  }
  const lines = args.output
    .map((line) => line.trim())
    .filter((line) => line !== '' && !SHELL_NOISE.test(line))
  const said =
    lines.find((line) => MISSING_CONVERSATION.test(line)) ?? (lines.slice(-2).join(' | ') || null)
  return {
    kind: 'exited',
    account: args.account,
    said,
    ...why,
    ...(args.exitCode === undefined ? {} : { exitCode: args.exitCode })
  }
}

const ACCOUNT_WHY_TEXT: Record<GameLeadReopenAccountWhy, string> = {
  recorded: 'the account it last ran on',
  transcript: 'the account whose store holds its conversation',
  unrecorded: 'what a new tab gets here, as its record names no account',
  removed: 'what a new tab gets here, as the account on its record is no longer in Orca'
}

// Why the own login by name once the host says why: a bare null used to hide which account ran.
const accountTextOf = (failure: GameLeadResumeFailure): string => {
  if (!failure.accountWhy) {
    return failure.account === null ? '' : ` on account ${failure.account}`
  }
  const on =
    failure.account === null ? ` on ${OWN_CLAUDE_LOGIN_LABEL}` : ` on account ${failure.account}`
  return `${on} (${ACCOUNT_WHY_TEXT[failure.accountWhy]})`
}

/** The host's English sentence, which older clients show as is. */
export const resumeFailureMessageOf = (failure: GameLeadResumeFailure): string => {
  if (failure.kind === 'missing') {
    return CLAUDE_RESUME_SESSION_MISSING_MESSAGE
  }
  const on = accountTextOf(failure)
  if (failure.kind === 'not-started') {
    return `Claude did not start in the reopened pane${on} before Orca stopped waiting`
  }
  const code = failure.exitCode === undefined ? '' : ` with code ${failure.exitCode}`
  return `Claude exited${code} instead of reopening the conversation${on}: ${
    failure.said ?? 'it closed without printing why'
  }`
}

/** The typed reason of a failed reopen, when the error carries one Orca knows. */
export const resumeFailureOfError = (error: unknown): GameLeadResumeFailure | null => {
  if (error instanceof ClaudeResumeFailedError) {
    return error.failure
  }
  return error instanceof Error && error.message === CLAUDE_RESUME_SESSION_MISSING_MESSAGE
    ? { kind: 'missing', account: null, said: null }
    : null
}

/** Each project's last lead conversation, one file per project, so it survives a restart of Orca. */
export class GameLeadSessions {
  constructor(
    private readonly dirOf: () => string,
    private readonly names?: GameStoreNaming
  ) {}

  /** Null for a missing or damaged record: the caller then starts a new lead. */
  async read(projectKey: string): Promise<GameLeadSession | null> {
    try {
      return sessionOf(JSON.parse(await readFile(this.fileOf(projectKey), 'utf8')))
    } catch {
      return null
    }
  }

  async write(projectKey: string, session: GameLeadSession): Promise<void> {
    await mkdir(this.dirOf(), { recursive: true })
    const file = this.fileOf(projectKey)
    const temp = `${file}.${randomUUID()}.tmp`
    await writeFile(temp, JSON.stringify(session), 'utf8')
    await rename(temp, file)
  }

  /** Retires a project's stored lead conversation, so the next claim does not reopen it. */
  async clear(projectKey: string): Promise<void> {
    await rm(this.fileOf(projectKey), { force: true })
  }

  private fileOf(projectKey: string): string {
    const name =
      this.names?.nameIn(this.dirOf(), '.lead.json', projectKey) ??
      createHash('sha256').update(projectKey).digest('hex').slice(0, 32)
    return join(this.dirOf(), `${name}.lead.json`)
  }
}

import type { OrchestrationCliCommand } from './cli-command'
import { personLanguageNameOf } from '../../../shared/person-language-rule'
import type { SupportedUiLocale } from '../../../shared/ui-locale'
import { MAX_ENVELOPE_CORRECTION_ATTEMPTS } from './worker-done-envelope'
import { DISPATCH_FIRST_SIGNAL_DEADLINE_MIN } from './dispatch-lifecycle-deadline'
import { QUOTED_TEXT_RULE } from '../../../shared/quoted-text-rule'

export type PreambleParams = {
  taskId: string
  // Why: completion and heartbeat payloads attribute activity to a specific
  // dispatch context (not just a task). A retried task has multiple
  // dispatch_contexts rows; keying worker_done/heartbeat on dispatchId
  // prevents stale messages from a previously-failed dispatch from completing
  // or refreshing the retry.
  dispatchId: string
  dispatchCapability?: string
  taskSpec: string
  coordinatorHandle: string
  workerHandle: string
  devMode?: boolean
  // Why: packaged WSL panes install the scoped launcher as `orca-ide`;
  // other execution hosts keep their existing bare `orca` bridge.
  cliCommand?: OrchestrationCliCommand
  // Why: populated by the coordinator's dispatch pre-flight (§3.1) only
  // when the target worktree is behind its tracking remote. When absent
  // or when `behind === 0`, the preamble emits no drift section. Callers
  // must NOT pre-populate this with empty data; the drift section is a
  // loud-but-rare signal tied to the `allow-stale-base: true` override
  // path, and polluting it for fresh worktrees would train workers to
  // ignore it.
  baseDrift?: {
    base: string
    behind: number
    recentSubjects: string[]
  }
  // Why: prompt-returning agents should idle after worker_done, while bare
  // shells have no agent prompt for Orca to reuse.
  workerKind?: 'prompt-returning-agent' | 'bare-shell'
  // Why: a game member's question can surface in the person's Inbox, so it follows their language.
  personLocale?: SupportedUiLocale
}

// Why: the dispatch preamble teaches agents about Orca's CLI commands for
// structured communication. Behavioral rules (body summary, heartbeat cadence,
// no-AskUserQuestion) live as inline comments above the relevant CLI example,
// not as a separate prose block — LLM readers anchor on examples and skim
// trailing prose, so rules must land at the point of use.
export function buildDispatchPreamble(params: PreambleParams): string {
  // Why: in dev mode, agents must use orca-dev to connect to the dev runtime's
  // socket. Without this, agents inside the dev Electron app would call the
  // production CLI and talk to the wrong Orca instance (Section 6.4).
  const cli = params.devMode ? 'orca-dev' : (params.cliCommand ?? 'orca')
  const postDoneInstructions = buildPostWorkerDoneInstructions({
    cli,
    workerKind: params.workerKind ?? 'prompt-returning-agent'
  })
  const capabilityFlag = params.dispatchCapability
    ? ` --dispatch-capability ${params.dispatchCapability}`
    : ''
  const language = personLanguageNameOf(params.personLocale)
  const askLanguageNote = language
    ? `  #\n  # A question can reach the person's Inbox: write the question and its options in ${language}.\n`
    : ''

  const header = `You are working inside Orca Lab, a multi-agent IDE. You are a dispatched worker.
Your coordinator's terminal handle is: ${params.coordinatorHandle}
Your task ID is: ${params.taskId}

You talk to the coordinator only through the CLI commands below. Do not use
Slack, GitHub comments, or any other channel to reach a human during the run.

${QUOTED_TEXT_RULE}

=== CLI COMMANDS ===

  # Report the terminal task outcome (REQUIRED exactly once).
  #
  # RULE: --body must be a 3-sentence executive summary (what you did,
  # what you found, what's left). Never send an empty body; the coordinator
  # reads the body first and only opens artifacts if it needs more detail.
  # If you produced a long-form artifact, include its path as
  # payload.reportPath so the coordinator can find it without a file search.
  #
  # RULE: send worker_done exactly once, with --outcome succeeded when the work
  # is done or --outcome failed when it is not. Never encode failure only in
  # prose and never silently exit. Include BOTH taskId and dispatchId so a late
  # completion from a failed retry cannot complete the current dispatch.
  # On a task with several PRs, send it after the last one and report each
  # earlier PR with merge_ready below.
  #
  # RULE: worker_done carries a typed envelope. Write it to a JSON file with
  # your own file-writing tool first — never inline it in the shell, which
  # mangles quotes. The runtime validates it and rejects a malformed or
  # incomplete one with the exact field errors; you may correct and resend it
  # ${MAX_ENVELOPE_CORRECTION_ATTEMPTS} times in this session, after which the
  # coordinator restarts the work in a fresh one.
  #
  # RULE: every verification claim carries its own level. "live" means you ran
  # the real thing and observed it; "unit" means tests only; "none" means you
  # did not verify it. status "success" cannot carry an unlabeled "none" claim —
  # say status "blocked" instead of claiming green you did not see.
  #
  # RULE: every claim is measured, inferred or guess. live and unit claims are
  # measured: their evidence names the command, the path or the number you saw.
  # A claim you read from code or docs is level "none" with basis "inferred";
  # one you did not check at all is basis "guess". A success needs a measured
  # claim that the work is done, and inferred or guess never counts toward it.
  # Label the same way in a merge_ready or escalation body: "measured.",
  # "inferred." or "guess." before each claim.
  #
  # Envelope file contents (status is one of success|blocked|failed; artifact
  # kind is one of pr|commit|file|report):
  # {
  #   "status": "success",
  #   "summary": "<what you did, what you found, what's left>",
  #   "artifacts": [{ "kind": "pr", "ref": "<pr url, sha, or path>" }],
  #   "verification": [
  #     { "claim": "<what you assert works>", "evidence": "<command output, PR check, file path>", "level": "live" },
  #     { "claim": "<a cause you read from code, not ran>", "evidence": "<file:line>", "level": "none", "basis": "inferred" }
  #   ],
  #   "outOfScopeWrites": ["<paths you wrote outside your brief, if any>"],
  #   "notesForNextAgent": "<what the next agent needs and must not redo>"
  # }
  ${cli} orchestration send --from ${params.workerHandle}${capabilityFlag} \\
    --type worker_done --subject "<short status>" \\
    --body "<3-sentence summary: what you did, what you found, what's left>" \\
    --task-id ${params.taskId} --dispatch-id ${params.dispatchId} --outcome succeeded \\
    --envelope-file "<path to the envelope JSON you just wrote>" \\
    --files-modified "path/a,path/b" \\
    --report-path "<optional: path to the full artifact>"

  # BEHAVIOR RULE: send ONE heartbeat as soon as you read this, before any
  # other work. It proves this brief reached you: a dispatch with no lifecycle
  # signal within ${DISPATCH_FIRST_SIGNAL_DEADLINE_MIN} minutes is failed. Do not send more heartbeats
  # and do not start a loop or timer for them: Orca watches your terminal and
  # agent state itself. Use \`ask\`, \`escalation\`, \`merge_ready\` or \`worker_done\` for anything the
  # coordinator must act on.
  #
  # Include BOTH taskId and dispatchId: the coordinator attributes the
  # heartbeat to the specific dispatch context, not just the task, so a
  # straggler heartbeat from a previously-failed dispatch cannot mask a
  # hung retry.
  ${cli} orchestration send --from ${params.workerHandle}${capabilityFlag} \\
    --type heartbeat --subject "alive" \\
    --task-id ${params.taskId} --dispatch-id ${params.dispatchId} \\
    --phase "starting"

  # Ask the coordinator a question and block until it answers.
  #
  # BEHAVIOR RULE #1 (MUST NOT VIOLATE):
  # NEVER use AskUserQuestion; use \`${cli} orchestration ask\` or send
  # --type decision_gate. AskUserQuestion opens a local TUI prompt that the
  # coordinator cannot see and cannot answer — your session will hang forever
  # waiting on a human. Every interactive question goes through \`ask\` below.
  #
  # The \`ask\` verb durably records a question in this Dispatch's Run and
  # blocks until the coordinator replies, then prints the reply body. If the
  # call times out or disconnects, resume with the returned message ID instead
  # of creating a duplicate question.
${askLanguageNote}  ${cli} orchestration ask --from ${params.workerHandle}${capabilityFlag} \\
    --question "<your question>" \\
    --options "<optional,comma,separated>" \\
    --timeout-ms 600000

  # Report one finished PR of a task with several PRs. Unlike worker_done it
  # keeps this Dispatch open: carry on with the next PR afterwards.
  ${cli} orchestration send --from ${params.workerHandle}${capabilityFlag} \\
    --type merge_ready --subject "PR #<number> ready" \\
    --body "<the PR, its head sha, what it covers and which PRs remain>" \\
    --task-id ${params.taskId} --dispatch-id ${params.dispatchId}

  # Escalate a blocker or failure (pre-completion, when you need the
  # coordinator to do something before you can continue):
  ${cli} orchestration send --from ${params.workerHandle}${capabilityFlag} \\
    --type escalation --subject "Blocked: <reason>" \\
    --body "<details>" \\
    --task-id ${params.taskId}

  # Check for messages from the coordinator:
  ${cli} orchestration check --terminal ${params.workerHandle}

${postDoneInstructions}`

  // Why: the drift section fires only when the coordinator allowed dispatch
  // against a stale worktree (via `allow-stale-base: true` in the task spec,
  // see §3.4) OR when behind>0 but under the refusal threshold. Either way
  // it is defense-in-depth: the worker sees the drift from line 1 instead
  // of discovering it via stale line numbers in artifacts later.
  const drift =
    params.baseDrift && params.baseDrift.behind > 0 ? buildDriftSection(params.baseDrift) : ''

  return `${header}${drift}

=== TASK ===
${params.taskSpec}`
}

function buildPostWorkerDoneInstructions({
  cli,
  workerKind
}: {
  cli: string
  workerKind: NonNullable<PreambleParams['workerKind']>
}): string {
  // Why: re-dispatch reaches idle agents as terminal input; inbox polling
  // after completion cannot receive that new TASK block and looks hung.
  if (workerKind === 'bare-shell') {
    return `=== AFTER YOU SEND worker_done ===

worker_done ends your turn for this task. Your dispatched work is complete:
stop and take no further actions — do NOT start new or unrelated work,
do NOT run a sleep/poll loop, and do NOT keep calling
\`${cli} orchestration check\`. The coordinator has already recorded your
completion and expects no further output.

Exit the shell after completion. Bare-shell workers have no idle agent
prompt for Orca Lab to reuse; if the coordinator has more for you it will
dispatch or prompt another worker with a fresh TASK block.`
  }

  return `=== AFTER YOU SEND worker_done ===

worker_done ends your turn for this task. Your dispatched work is complete:
stop, return to an idle prompt, and take no further actions — do NOT start
new or unrelated work, do NOT run a sleep/poll loop, and do NOT keep calling
\`${cli} orchestration check\`. The coordinator has already recorded your
completion and expects no further output.

A direct instruction from the user takes precedence over this idle rule.
Treat it as new user-owned work: follow it without coordinator approval or a
fresh Dispatch, and do not send lifecycle messages using the settled task or
Dispatch IDs. Never refuse a direct user request because you were a worker.

Do not exit the shell. Your terminal stays available, and if the
coordinator has more for you it will re-engage this terminal with a fresh
preamble + TASK block, which arrives as new input. Treat that as supervised
work under the new Dispatch; ignore stale follow-ups from the settled task.`
}

function buildDriftSection(drift: NonNullable<PreambleParams['baseDrift']>): string {
  const subjects = drift.recentSubjects.map((s) => `  - ${s}`).join('\n')
  return `

--- BASE DRIFT ---
Your worktree HEAD is ${drift.behind} commits behind ${drift.base}. The 5 most recent
subjects on ${drift.base} NOT in your worktree:
${subjects}

If any look relevant to your task, either pull them in (\`git pull --rebase
${drift.base}\` or equivalent) or escalate to the coordinator before starting.
---`
}

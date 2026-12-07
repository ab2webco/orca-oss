import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { buildDispatchPreamble } from './preamble'
import { QUOTED_TEXT_RULE } from '../../../shared/quoted-text-rule'

function baseParams(overrides: Partial<Parameters<typeof buildDispatchPreamble>[0]> = {}) {
  return {
    taskId: 'task_abc123',
    dispatchId: 'ctx_def456',
    taskSpec: 'Implement the login form',
    coordinatorHandle: 'term_coord',
    workerHandle: 'term_worker',
    ...overrides
  }
}

function afterWorkerDoneSection(result: string) {
  const sectionStart = result.indexOf('=== AFTER YOU SEND worker_done ===')
  const sectionEnd = result.indexOf('=== TASK ===')

  expect(sectionStart).toBeGreaterThan(-1)
  expect(sectionEnd).toBeGreaterThan(sectionStart)

  return result.slice(sectionStart, sectionEnd)
}

describe('buildDispatchPreamble', () => {
  // ORCA-1598: who gives orders comes before any command or task text a ticket could fill.
  it('says who gives orders and how quoted text is fenced before the commands and the task', () => {
    const result = buildDispatchPreamble(baseParams())
    const rule = result.indexOf(QUOTED_TEXT_RULE)

    expect(rule).toBeGreaterThan(result.indexOf('Your task ID is: task_abc123'))
    expect(rule).toBeLessThan(result.indexOf('=== CLI COMMANDS ==='))
    expect(rule).toBeLessThan(result.indexOf('=== TASK ==='))
  })

  it('substitutes template variables', () => {
    const result = buildDispatchPreamble(baseParams())

    expect(result).toContain('task_abc123')
    expect(result).toContain('ctx_def456')
    expect(result).toContain('term_coord')
    expect(result).toContain('Implement the login form')
    expect(result).not.toContain('{{')
  })

  it('includes worker_done command with --body 3-sentence summary prompt and reportPath', () => {
    const result = buildDispatchPreamble(baseParams())

    expect(result).toContain('worker_done')
    expect(result).toContain('orchestration send')
    expect(result).toContain('orchestration check')
    expect(result).toContain('--body')
    expect(result).toMatch(/3-sentence summary/)
    expect(result).toContain('reportPath')
    expect(result).toContain('--task-id task_abc123')
    expect(result).toContain('--dispatch-id ctx_def456')
    expect(result).toContain('--outcome succeeded')
    expect(result).toContain('--envelope-file "<path to the envelope JSON you just wrote>"')
    expect(result).toContain('"status": "success"')
    expect(result).toContain('"level": "live"')
    expect(result).toContain('status "success" cannot carry an unlabeled "none" claim')
    expect(result).toContain('"basis": "inferred"')
    expect(result).toContain('"inferred." or "guess." before each claim')
    expect(result).toContain('--files-modified "path/a,path/b"')
    expect(result).toContain('--report-path "<optional: path to the full artifact>"')
    expect(result).toMatch(/orchestration send --from term_worker/)
    expect(result).not.toContain('orchestration send --to term_coord')
  })

  it(
    'CLI examples parse as valid shell (bash -n on the extracted block)',
    { timeout: 15_000 },
    () => {
      const result = buildDispatchPreamble(baseParams())
      // Why: feeding `bash -n` the full preamble falsely fails on apostrophes
      // in the surrounding prose. Slice between the CLI markers and strip
      // shell-style comment lines so we only syntax-check the commands.
      const cliStart = result.indexOf('=== CLI COMMANDS ===')
      const cliEnd = result.indexOf('=== AFTER YOU SEND worker_done ===')
      expect(cliStart).toBeGreaterThan(-1)
      expect(cliEnd).toBeGreaterThan(cliStart)
      const block = result.slice(cliStart, cliEnd)
      const stripped = block
        .split('\n')
        .filter((line) => !line.trim().startsWith('#'))
        .filter((line) => !line.trim().startsWith('==='))
        .join('\n')

      const check = spawnSync('bash', ['-n'], {
        input: stripped,
        encoding: 'utf8',
        timeout: 20_000
      })
      expect(check.error).toBeUndefined()
      expect(check.status).toBe(0)
    }
  )

  it('asks for one start heartbeat with taskId and dispatchId, and no periodic loop (ORCA-746)', () => {
    const result = buildDispatchPreamble(baseParams())
    expect(result).toContain('--type heartbeat')
    expect(result).toContain('--subject "alive"')
    expect(result).toMatch(/send ONE heartbeat as soon as you read this/)
    expect(result).toMatch(/Do not send more heartbeats/)
    expect(result).not.toMatch(/every \d+ minutes/)
    expect(result).not.toMatch(/themselves liveness signals/)
    // Why: the ORCA-191 deadline keeps its value; only the beat cadence changed.
    expect(result).toMatch(/no lifecycle\n  # signal within 11 minutes is failed/)
    // Both taskId and dispatchId are rendered as structured payload flags
    // (regression guard for §5.3.4 attribution — dispatchId attribution
    // prevents the zombie-heartbeat-masks-hung-retry race).
    expect(result).toContain('--task-id task_abc123')
    expect(result).toContain('--dispatch-id ctx_def456')
    expect(result).toContain('--phase "starting"')
    expect(result).toMatch(/orchestration send --from term_worker/)
  })

  it('includes ask block with BEHAVIOR RULE #1 forbidding AskUserQuestion', () => {
    const result = buildDispatchPreamble(baseParams())
    expect(result).toMatch(/orchestration ask --from term_worker/)
    expect(result).toContain('--question')
    expect(result).toContain('--timeout-ms 600000')
    // Why: the exact phrase is asserted so the rule can't be trimmed away by
    // accident. BEHAVIOR RULE #1 is the only place AskUserQuestion appears.
    expect(result).toContain('BEHAVIOR RULE #1')
    expect(result).toContain('NEVER use AskUserQuestion')
    // AskUserQuestion must appear ONLY inside the rule text, not anywhere
    // else (e.g., not in an example payload or header). Count occurrences
    // of the exact token as a sanity check.
    const occurrences = (result.match(/AskUserQuestion/g) ?? []).length
    expect(occurrences).toBe(2)
  })

  // Why: a member question surfaces in the person's Team panel Inbox, so it must be in their language.
  it('asks a member to write its questions in Spanish when the person reads Spanish', () => {
    const result = buildDispatchPreamble(baseParams({ personLocale: 'es' }))

    expect(result).toContain('write the question and its options in Spanish')
  })

  it('adds no language rule for an English reader', () => {
    expect(buildDispatchPreamble(baseParams({ personLocale: 'en' }))).toBe(
      buildDispatchPreamble(baseParams())
    )
  })

  it('binds every injected worker command to the dispatched terminal', () => {
    const result = buildDispatchPreamble(baseParams())

    expect(result).toMatch(/orchestration ask --from term_worker/)
    expect(result).toMatch(/orchestration send --from term_worker \\\n    --type escalation/)
    expect(result).toContain('orchestration check --terminal term_worker')
  })

  it('carries the minted Dispatch capability on lifecycle and question commands', () => {
    const result = buildDispatchPreamble({
      ...baseParams(),
      dispatchCapability: 'dcap_test_secret'
    })

    expect(result.match(/--dispatch-capability dcap_test_secret/g)).toHaveLength(5)
    expect(result).not.toContain('"dispatchCapability"')
  })

  it('reports a finished PR of a multi-PR task without ending the Dispatch (ORCA-1544)', () => {
    const result = buildDispatchPreamble(baseParams())

    expect(result).toMatch(/--type merge_ready --subject "PR #<number> ready"/)
    expect(result).toContain('keeps this Dispatch open')
    expect(result).toContain('send it after the last one and report each')
  })

  it('idles prompt-returning workers while preserving direct user authority', () => {
    const result = buildDispatchPreamble(baseParams())
    const section = afterWorkerDoneSection(result)

    expect(section).toContain('=== AFTER YOU SEND worker_done ===')
    expect(section).toContain('worker_done ends your turn for this task')
    expect(section).toContain('return to an idle prompt')
    expect(section).toContain('Do not exit the shell')
    expect(section).toContain('do NOT run a sleep/poll loop')
    expect(section).toContain('do NOT keep calling')
    expect(section).toContain('A direct instruction from the user takes precedence')
    expect(section).toMatch(/follow it without coordinator approval or a\s+fresh Dispatch/)
    expect(section).toMatch(
      /do not send lifecycle messages using the settled task or\s+Dispatch IDs/
    )
    expect(section).toContain('Never refuse a direct user request because you were a worker')
    expect(section).toMatch(/fresh\s+preamble \+ TASK block/)
    expect(section).not.toMatch(/2 minutes/)
    expect(section).not.toMatch(/10 minutes/)
    expect(section).not.toMatch(/may exit/)
    expect(section).not.toMatch(/grace period/)
  })

  it('tells bare-shell workers to exit after worker_done', () => {
    const result = buildDispatchPreamble(baseParams({ workerKind: 'bare-shell' }))
    const section = afterWorkerDoneSection(result)

    expect(section).toContain('Exit the shell after completion')
    expect(section).toContain('Bare-shell workers have no idle agent')
    expect(section).toContain('do NOT run a sleep/poll loop')
    expect(section).not.toContain('Do not exit the shell')
    expect(section).not.toMatch(/2 minutes/)
    expect(section).not.toMatch(/may exit/)
  })

  it('uses === TASK === separator with the task spec appended', () => {
    const result = buildDispatchPreamble(baseParams({ taskSpec: 'refactor the auth module' }))
    expect(result).toContain('=== TASK ===')
    expect(result).toContain('refactor the auth module')
  })

  it('uses orca CLI by default when devMode is not set', () => {
    const result = buildDispatchPreamble(baseParams())
    expect(result).toContain('orca orchestration send')
    expect(result).toContain('orca orchestration check')
    expect(result).toContain('orca orchestration ask')
  })

  it('uses orca-dev CLI when devMode is true', () => {
    const result = buildDispatchPreamble(baseParams({ devMode: true, cliCommand: 'orca-ide' }))
    expect(result).toContain('orca-dev orchestration send')
    expect(result).toContain('orca-dev orchestration check')
    expect(result).toContain('orca-dev orchestration ask')
    const fragments = result.split('orca-dev')
    for (const fragment of fragments) {
      expect(fragment).not.toMatch(/orca orchestration/)
    }
  })

  it('uses orca CLI when devMode is false', () => {
    const result = buildDispatchPreamble(baseParams({ devMode: false }))
    expect(result).toContain('orca orchestration send')
    expect(result).toContain('orca orchestration check')
  })

  it('uses the exact orca-ide command for packaged WSL workers', () => {
    const result = buildDispatchPreamble(baseParams({ cliCommand: 'orca-ide' }))

    expect(result).toContain('orca-ide orchestration send')
    expect(result).toContain('orca-ide orchestration check')
    expect(result).toContain('orca-ide orchestration ask')
    expect(result).not.toMatch(/(^|\s)orca orchestration/m)
  })

  it('appends a BASE DRIFT section when baseDrift.behind > 0', () => {
    const result = buildDispatchPreamble({
      taskId: 'task_x',
      dispatchId: 'ctx_x',
      taskSpec: 'do stuff',
      coordinatorHandle: 'term_c',
      workerHandle: 'term_w',
      baseDrift: {
        base: 'origin/main',
        behind: 7,
        recentSubjects: ['fix: A', 'feat: B', 'chore: C']
      }
    })

    expect(result).toContain('--- BASE DRIFT ---')
    expect(result).toContain('7 commits behind origin/main')
    expect(result).toContain('  - fix: A')
    expect(result).toContain('  - feat: B')
    expect(result).toContain('  - chore: C')
    // drift section must appear before the task spec
    expect(result.indexOf('--- BASE DRIFT ---')).toBeLessThan(result.indexOf('=== TASK ==='))
  })

  it('omits the drift section when baseDrift.behind is 0', () => {
    const result = buildDispatchPreamble({
      taskId: 'task_x',
      dispatchId: 'ctx_x',
      taskSpec: 'do stuff',
      coordinatorHandle: 'term_c',
      workerHandle: 'term_w',
      baseDrift: {
        base: 'origin/main',
        behind: 0,
        recentSubjects: []
      }
    })

    expect(result).not.toContain('--- BASE DRIFT ---')
    expect(result).not.toContain('commits behind')
  })

  it('omits the drift section when baseDrift is undefined', () => {
    const result = buildDispatchPreamble({
      taskId: 'task_x',
      dispatchId: 'ctx_x',
      taskSpec: 'do stuff',
      coordinatorHandle: 'term_c',
      workerHandle: 'term_w'
    })

    expect(result).not.toContain('--- BASE DRIFT ---')
    expect(result).not.toContain('commits behind')
  })

  it('lists drift subjects in the order provided, each prefixed with two spaces and dash', () => {
    const result = buildDispatchPreamble({
      taskId: 'task_x',
      dispatchId: 'ctx_x',
      taskSpec: 'do stuff',
      coordinatorHandle: 'term_c',
      workerHandle: 'term_w',
      baseDrift: {
        base: 'origin/main',
        behind: 3,
        recentSubjects: ['first', 'second', 'third']
      }
    })

    const firstIdx = result.indexOf('  - first')
    const secondIdx = result.indexOf('  - second')
    const thirdIdx = result.indexOf('  - third')
    expect(firstIdx).toBeGreaterThanOrEqual(0)
    expect(secondIdx).toBeGreaterThan(firstIdx)
    expect(thirdIdx).toBeGreaterThan(secondIdx)
  })

  it('renders a stable snapshot of the full preamble', () => {
    // Why: single strict snapshot catches any accidental regression in
    // formatting or rule presence in one line.
    const result = buildDispatchPreamble({
      taskId: 'task_SNAP',
      dispatchId: 'ctx_SNAP',
      taskSpec: 'TASK_BODY',
      coordinatorHandle: 'term_COORD',
      workerHandle: 'term_WORKER'
    })
    expect(result).toMatchSnapshot()
  })
})

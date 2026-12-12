import type { PermissionUpdate } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import type { AgentJournalApprovalItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { ClaudeApprovalPrompts } from './claude-approval-prompts'
import type { ProjectedJournalRow } from './claude-sdk-journal-projection'

const suggestions: PermissionUpdate[] = [
  { type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'allow', destination: 'session' }
]

function prompts() {
  const rows: ProjectedJournalRow[] = []
  const broker = new ClaudeApprovalPrompts(
    (written) => rows.push(...written),
    () => ({ kind: 'turn', turnItemId: 'turn:1' }),
    () => 1000
  )
  const ask = (
    toolName: string,
    input: Record<string, unknown>,
    signal = new AbortController().signal
  ) =>
    broker.canUseTool(toolName, input, {
      signal,
      suggestions,
      toolUseID: 'tool-1',
      requestId: 'request-1'
    })
  const body = (index: number) => rows[index].body as AgentJournalApprovalItem
  return { broker, rows, ask, body }
}

describe('ClaudeApprovalPrompts', () => {
  it("writes the ask as a pending approval row with upstream's choices", () => {
    const { rows, ask, body } = prompts()
    void ask('Bash', { command: 'ls' })

    expect(rows[0]).toMatchObject({
      itemId: 'claude-approval:tool-1',
      turnScope: { kind: 'turn', turnItemId: 'turn:1' }
    })
    expect(body(0)).toMatchObject({
      kind: 'approval',
      title: 'Allow Bash?',
      toolName: 'Bash',
      declineFeedback: true,
      resolution: { state: 'pending', selectedOptionId: null }
    })
    expect(body(0).options.map((option) => option.id)).toEqual(['allow', 'allowForSession', 'deny'])
  })

  it('allows the call once, or for the session with the suggested rules', async () => {
    const once = prompts()
    const allowed = once.ask('Bash', { command: 'ls' })
    expect(once.broker.respond({ itemId: 'claude-approval:tool-1', optionId: 'allow' }, 'me')).toBe(
      'resolved'
    )
    expect(await allowed).toEqual({ behavior: 'allow', updatedInput: { command: 'ls' } })
    expect(once.body(1).resolution).toEqual({
      state: 'resolved',
      selectedOptionId: 'allow',
      resolvedBy: 'me',
      resolvedAt: 1000
    })

    const session = prompts()
    const always = session.ask('Bash', { command: 'ls' })
    session.broker.respond({ itemId: 'claude-approval:tool-1', optionId: 'allowForSession' }, 'me')
    expect(await always).toEqual({
      behavior: 'allow',
      updatedInput: { command: 'ls' },
      updatedPermissions: suggestions
    })
  })

  it("denies with the person's words as the agent's reason", async () => {
    const { broker, ask, body } = prompts()
    const denied = ask('Bash', { command: 'rm -rf /' })

    broker.respond(
      { itemId: 'claude-approval:tool-1', optionId: 'deny', feedback: ' not that ' },
      'me'
    )

    expect(await denied).toEqual({ behavior: 'deny', message: 'not that' })
    expect(body(1).resolution).toMatchObject({ state: 'resolved', feedback: 'not that' })
  })

  it('cancels the row when Claude withdraws the ask', async () => {
    const { ask, body } = prompts()
    const controller = new AbortController()
    const asked = ask('Bash', { command: 'ls' }, controller.signal)

    controller.abort()

    expect(await asked).toMatchObject({ behavior: 'deny', interrupt: true })
    expect(body(1).resolution).toMatchObject({ state: 'cancelled', selectedOptionId: null })
  })

  it('presents ExitPlanMode as a plan to approve', () => {
    const { ask, body } = prompts()
    void ask('ExitPlanMode', { plan: '1. Read\n2. Fix' })

    expect(body(0)).toMatchObject({
      title: 'Review proposed plan',
      subject: { kind: 'plan', text: '1. Read\n2. Fix' },
      detail: '1. Read\n2. Fix'
    })
    expect(body(0).toolName).toBeUndefined()
    expect(body(0).options.map((option) => option.label)).toEqual(['Approve plan', 'Keep planning'])
  })

  it('refuses an answer that is not one of the choices, and cancels every open ask', async () => {
    const { broker, ask } = prompts()
    const asked = ask('Bash', { command: 'ls' })

    expect(broker.respond({ itemId: 'claude-approval:tool-1', optionId: 'maybe' }, 'me')).toBe(
      'unknown-option'
    )
    expect(broker.respond({ itemId: 'other', optionId: 'allow' }, 'me')).toBe('unknown-item')
    broker.cancelAll()
    expect(await asked).toMatchObject({ behavior: 'deny', interrupt: true })
  })
})

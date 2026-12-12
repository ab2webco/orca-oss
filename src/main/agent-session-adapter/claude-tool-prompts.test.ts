import type { PermissionUpdate } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import type {
  AgentJournalApprovalItem,
  AgentJournalQuestionItem
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { ProjectedJournalRow } from './claude-sdk-journal-projection'
import { ClaudeToolPrompts } from './claude-tool-prompts'

const suggestions: PermissionUpdate[] = [
  {
    type: 'addRules',
    rules: [{ toolName: 'Bash' }],
    behavior: 'allow',
    destination: 'localSettings'
  }
]
const ITEM = 'claude-prompt:tool-1'

function prompts() {
  const rows: ProjectedJournalRow[] = []
  const broker = new ClaudeToolPrompts(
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
  const approval = (index: number) => rows[index].body as AgentJournalApprovalItem
  const question = (index: number) => rows[index].body as AgentJournalQuestionItem
  const option = (optionId: string, feedback?: string) =>
    ({ kind: 'option', optionId, ...(feedback !== undefined ? { feedback } : {}) }) as const
  return { broker, rows, ask, approval, question, option }
}

describe('ClaudeToolPrompts approvals', () => {
  it("writes the ask as a pending approval row with upstream's choices", () => {
    const { rows, ask, approval } = prompts()
    void ask('Bash', { command: 'ls' })

    expect(rows[0]).toMatchObject({
      itemId: ITEM,
      turnScope: { kind: 'turn', turnItemId: 'turn:1' }
    })
    expect(approval(0)).toMatchObject({
      kind: 'approval',
      title: 'Allow Bash?',
      toolName: 'Bash',
      declineFeedback: true,
      resolution: { state: 'pending', selectedOptionId: null }
    })
    expect(approval(0).options.map((option) => option.id)).toEqual([
      'allow',
      'allowForSession',
      'deny'
    ])
  })

  it('allows once, or for this session with the suggested rules scoped to the session', async () => {
    const once = prompts()
    const allowed = once.ask('Bash', { command: 'ls' })
    expect(once.broker.respond(ITEM, once.option('allow'), 'me')).toBe('resolved')
    expect(await allowed).toEqual({
      behavior: 'allow',
      updatedInput: { command: 'ls' },
      toolUseID: 'tool-1'
    })
    expect(once.approval(1).resolution).toEqual({
      state: 'resolved',
      selectedOptionId: 'allow',
      resolvedBy: 'me',
      resolvedAt: 1000
    })

    const session = prompts()
    const always = session.ask('Bash', { command: 'ls' })
    session.broker.respond(ITEM, session.option('allowForSession'), 'me')
    expect(await always).toMatchObject({
      behavior: 'allow',
      updatedPermissions: [{ type: 'addRules', destination: 'session' }]
    })
  })

  it("denies with the person's words as the agent's reason", async () => {
    const { broker, ask, approval, option } = prompts()
    const denied = ask('Bash', { command: 'rm -rf /' })

    broker.respond(ITEM, option('deny', ' not that '), 'me')

    expect(await denied).toEqual({
      behavior: 'deny',
      message: 'The user denied this action and said:\nnot that',
      toolUseID: 'tool-1'
    })
    expect(approval(1).resolution).toMatchObject({ state: 'resolved', feedback: 'not that' })
  })

  it('presents ExitPlanMode as a plan to approve or keep planning', async () => {
    const { broker, ask, approval, option } = prompts()
    const asked = ask('ExitPlanMode', { plan: '1. Read\n2. Fix' })

    expect(approval(0)).toMatchObject({
      title: 'Review proposed plan',
      subject: { kind: 'plan', text: '1. Read\n2. Fix' },
      detail: '1. Read\n2. Fix'
    })
    expect(approval(0).toolName).toBeUndefined()
    expect(approval(0).options.map((choice) => choice.label)).toEqual([
      'Approve plan',
      'Keep planning'
    ])
    broker.respond(ITEM, option('deny'), 'me')
    expect(await asked).toMatchObject({
      behavior: 'deny',
      message: 'The user asked you to keep planning. Revise the plan and call ExitPlanMode again.'
    })
  })

  it('cancels the row when Claude withdraws the ask, and refuses a choice it does not offer', async () => {
    const { broker, ask, approval, option } = prompts()
    const controller = new AbortController()
    const asked = ask('Bash', { command: 'ls' }, controller.signal)

    expect(broker.respond(ITEM, option('maybe'), 'me')).toBe('invalid-response')
    expect(broker.respond('other', option('allow'), 'me')).toBe('unknown-item')
    controller.abort()

    expect(await asked).toMatchObject({ behavior: 'deny', interrupt: true })
    expect(approval(1).resolution).toMatchObject({ state: 'cancelled', selectedOptionId: null })
  })
})

describe('ClaudeToolPrompts questions', () => {
  const input = {
    questions: [
      {
        question: 'Which database?',
        header: 'Database',
        multiSelect: false,
        options: [
          { label: 'Postgres', description: 'Relational' },
          { label: 'SQLite', description: 'File' }
        ]
      },
      {
        question: 'Which extras?',
        header: 'Extras',
        multiSelect: true,
        options: [{ label: 'Cache' }, { label: 'Search' }]
      }
    ]
  }

  it("writes AskUserQuestion as upstream's grouped question row", () => {
    const { ask, question } = prompts()
    void ask('AskUserQuestion', input)

    expect(question(0)).toMatchObject({
      kind: 'question',
      question: 'Which database?',
      options: [],
      resolution: { state: 'pending' }
    })
    expect(question(0).questions).toEqual([
      {
        id: 'q1',
        question: 'Which database?',
        header: 'Database',
        options: [
          { id: 'q1:choice-1', label: 'Postgres', description: 'Relational' },
          { id: 'q1:choice-2', label: 'SQLite', description: 'File' }
        ],
        multiSelect: false,
        freeTextQuestionId: 'q1',
        skippable: true
      },
      expect.objectContaining({ id: 'q2', multiSelect: true })
    ])
  })

  it('answers Claude under each question text, with labels and typed answers', async () => {
    const { broker, ask, question } = prompts()
    const asked = ask('AskUserQuestion', input)
    const answers = [
      { questionId: 'q1', optionIds: ['q1:choice-2'] },
      { questionId: 'q2', optionIds: ['q2:choice-1'], other: 'Queue' }
    ]

    expect(broker.respond(ITEM, { kind: 'answers', answers }, 'me')).toBe('resolved')

    expect(await asked).toEqual({
      behavior: 'allow',
      updatedInput: {
        ...input,
        answers: { 'Which database?': 'SQLite', 'Which extras?': ['Cache', 'Queue'] }
      },
      toolUseID: 'tool-1'
    })
    expect(question(1).resolution).toMatchObject({ state: 'resolved', answers })
  })

  it('refuses answers that fit no question, and tells Claude to wait when the chat ends', async () => {
    const { broker, ask } = prompts()
    const asked = ask('AskUserQuestion', input)

    expect(
      broker.respond(
        ITEM,
        { kind: 'answers', answers: [{ questionId: 'q1', optionIds: [] }] },
        'me'
      )
    ).toBe('invalid-response')
    expect(broker.respond(ITEM, { kind: 'option', optionId: 'allow' }, 'me')).toBe(
      'invalid-response'
    )
    broker.cancelAll()

    expect(await asked).toMatchObject({
      behavior: 'deny',
      message:
        'The user dismissed these questions without answering. End your turn and wait for them.'
    })
  })
})

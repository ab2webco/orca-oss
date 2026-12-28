import { describe, expect, it, vi } from 'vitest'
import { teamLeadStatusOf, teamMemberStatusOf } from './team-agent-status'
import { teamActionWords } from './team-live-action-words'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}))

const COMMAND = 'C="$ORCA_GAME_CLI"; "$C" orchestration worker-release --dispatch ctx_1 --json'

describe('teamActionWords', () => {
  it('names what a tool does and never prints the command it ran', () => {
    expect(teamActionWords({ kind: 'tool', tool: 'Bash', detail: COMMAND })).toBe(
      'Running a command'
    )
    expect(
      teamActionWords({ kind: 'tool', tool: 'Read', detail: 'src/shared/game-state.ts' })
    ).toBe('Reading game-state.ts')
    expect(teamActionWords({ kind: 'tool', tool: 'Edit', detail: null })).toBe('Editing files')
    expect(teamActionWords({ kind: 'tool', tool: 'Grep', detail: 'needle -r' })).toBe(
      'Searching the code'
    )
    expect(teamActionWords({ kind: 'tool', tool: 'mcp__plane__list_states', detail: 'x' })).toBe(
      'List states'
    )
  })

  // ORCA-1783: a Codex member editing read "Apply patch" in the Spanish UI, a tool name no one translated.
  it("words every agent's edit and command tools through the translated lines", () => {
    expect(teamActionWords({ kind: 'tool', tool: 'apply_patch', detail: 'src/a/b.ts' })).toBe(
      'Editing b.ts'
    )
    expect(teamActionWords({ kind: 'tool', tool: 'apply_patch', detail: null })).toBe(
      'Editing files'
    )
    expect(teamActionWords({ kind: 'tool', tool: 'exec_command', detail: 'ls' })).toBe(
      'Running a command'
    )
    expect(teamActionWords({ kind: 'tool', tool: 'Shell', detail: 'ls' })).toBe('Running a command')
  })

  it('keeps a linked id and leaves a question to Needs you', () => {
    expect(
      teamActionWords({ kind: 'link', name: 'Plane', id: 'NETSA-49', url: 'u', running: true })
    ).toBe('Plane · NETSA-49')
    expect(teamActionWords({ kind: 'question', text: 'Ship it?', options: [] })).toBeNull()
  })
})

describe('teamLeadStatusOf', () => {
  it('reads waiting for you while a question is open, whatever its condition and mark say', () => {
    // The owner's report: Home said Working, the Team tab said Done, for the same lead.
    const lead = {
      status: 'done' as const,
      condition: 'working' as const,
      ownerAsk: { ticket: 'NETSA-47' },
      liveAction: { kind: 'tool' as const, tool: 'Bash', detail: COMMAND },
      waitingOn: 0
    }
    expect(teamLeadStatusOf(lead)).toEqual({
      tone: 'attention',
      label: 'Waiting for you',
      line: 'Question on NETSA-47',
      asks: true,
      mark: true
    })
  })

  it('names the condition and what the lead does in words', () => {
    const view = teamLeadStatusOf({
      status: 'working',
      condition: 'working',
      ownerAsk: null,
      liveAction: { kind: 'tool', tool: 'Bash', detail: COMMAND },
      waitingOn: 0
    })
    expect(view).toEqual({
      tone: 'working',
      label: 'Working',
      line: 'Running a command',
      asks: false,
      mark: true
    })
  })

  it('says it waits on members when its own turn ended', () => {
    expect(
      teamLeadStatusOf({
        status: 'idle',
        condition: 'idle',
        ownerAsk: null,
        liveAction: null,
        waitingOn: 2
      }).line
    ).toBe('Waiting on 2 agents')
  })

  // Why: a lead whose turn ended sits at its prompt ready for the next one; 'Done' read as finished for good.
  it('reads ready, never done, when its turn ended and nothing is pending', () => {
    for (const condition of ['done', 'idle'] as const) {
      const view = teamLeadStatusOf({
        status: 'idle',
        condition,
        ownerAsk: null,
        liveAction: null,
        waitingOn: 0
      })
      expect(view.label).toBe('Ready')
      expect(view.line).toBeNull()
    }
  })
})

describe('teamMemberStatusOf', () => {
  const base: Parameters<typeof teamMemberStatusOf>[0] = {
    status: 'working',
    condition: 'working',
    needsYou: false,
    ask: null,
    liveAction: { kind: 'tool', tool: 'Bash', detail: COMMAND },
    pr: null,
    queue: undefined
  }

  it('reads the command as words', () => {
    expect(teamMemberStatusOf(base).line).toBe('Running a command')
  })

  it('reads waiting for you with what it asks when it needs the person', () => {
    expect(
      teamMemberStatusOf({ ...base, needsYou: true, ask: { kind: 'permission', tool: 'Bash' } })
    ).toEqual({
      tone: 'attention',
      label: 'Waiting for you',
      line: 'Permission prompt: Bash',
      asks: true,
      // Why: the needs-you `?` repeated what the line already says (ORCA-1783).
      mark: false
    })
  })

  it('keeps the needs-you mark when the member waits on an answer in the Inbox', () => {
    const view = teamMemberStatusOf({ ...base, needsYou: true, ask: { kind: 'inbox' } })
    expect(view.line).toBe('Waiting for your answer')
    expect(view.mark).toBe(true)
  })
})

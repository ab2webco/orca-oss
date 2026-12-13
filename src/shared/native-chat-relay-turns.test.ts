import { describe, expect, it } from 'vitest'
import { nativeChatRelayTurnOf, visibleNativeChatMessages } from './native-chat-relay-turns'
import type { NativeChatMessage, NativeChatTurnOrigin } from './native-chat-types'

function user(text: string, origin?: NativeChatTurnOrigin, id = 'u1'): NativeChatMessage {
  return {
    id,
    role: 'user',
    blocks: [{ type: 'text', text }],
    timestamp: 1,
    source: 'transcript',
    ...(origin ? { origin } : {})
  }
}

// Shapes as Claude Code wrote them in a member's transcript on 2026-12-10.
const JEV_PROMPT = [
  'The orca-jev-mod-skills plugin sent a message:',
  'CI for 8adc861 on fabolivark/orca-1673: superseded by 2ae9aee',
  '',
  'This is how Claude Code surfaces a prompt a plugin submits between turns — it starts this turn in the user’s place. Address the message above.'
].join('\n')
const LEAD_WATCH_PROMPT = [
  'The orca-game plugin sent a message:',
  'Orca: the orca-game mod runs your lead watch (`game watch --lead`) and restarts it when it ends: do not arm another.',
  'It hands you its lines as prompts like this one; later ones carry the lines alone.',
  '',
  'report Toad worker_done ORCA-1687 read: msg_1',
  'alert Pip idle 12m',
  '',
  'This is how Claude Code surfaces a prompt a plugin submits between turns — it starts this turn in the user’s place. Address the message above.'
].join('\n')
const TASK_NOTIFICATION = [
  '<task-notification>',
  '<task-id>banpoqagx</task-id>',
  '<status>completed</status>',
  '<summary>Background command "Wait for #1817\'s CI at the fixed head" completed (exit code 0)</summary>',
  '</task-notification>'
].join('\n')
const BRIEF = [
  '<pasted_content id="36a1">',
  'You are working inside Orca Lab, a multi-agent IDE. You are a dispatched worker.',
  "Your coordinator's terminal handle is: Run home",
  'Your task ID is: task_1',
  '',
  '=== TASK ===',
  'Continue ORCA-1687 from main.',
  '</pasted_content>'
].join('\n')

describe('nativeChatRelayTurnOf', () => {
  it('folds a plugin prompt to its message, named by the plugin', () => {
    expect(
      nativeChatRelayTurnOf(user(JEV_PROMPT, { kind: 'plugin', name: 'orca-jev-mod-skills' }))
    ).toEqual({
      kind: 'plugin',
      source: 'orca-jev-mod-skills',
      summary: 'CI for 8adc861 on fabolivark/orca-1673: superseded by 2ae9aee',
      body: 'CI for 8adc861 on fabolivark/orca-1673: superseded by 2ae9aee'
    })
  })

  it("names the lead watch's first report line, not its preamble", () => {
    const relay = nativeChatRelayTurnOf(
      user(LEAD_WATCH_PROMPT, { kind: 'plugin', name: 'orca-game' })
    )
    expect(relay?.summary).toBe('report Toad worker_done ORCA-1687 read: msg_1 (+1)')
    expect(relay?.body).toContain('alert Pip idle 12m')
    expect(relay?.body).not.toContain('This is how Claude Code surfaces')
  })

  it('reads a plugin prompt from its text when the turn carries no origin (hook source, older host)', () => {
    expect(nativeChatRelayTurnOf(user(JEV_PROMPT))?.source).toBe('orca-jev-mod-skills')
  })

  it('keeps a person who types the plugin wrapper as the person', () => {
    expect(nativeChatRelayTurnOf(user(JEV_PROMPT, { kind: 'human' }))).toBeNull()
  })

  it('folds a background task notice to its summary', () => {
    const relay = nativeChatRelayTurnOf(user(TASK_NOTIFICATION, { kind: 'task-notification' }))
    expect(relay).toMatchObject({
      kind: 'background-task',
      summary: 'Background command "Wait for #1817\'s CI at the fixed head" completed (exit code 0)'
    })
    expect(nativeChatRelayTurnOf(user(TASK_NOTIFICATION))?.kind).toBe('background-task')
  })

  it('names how a background task ended, so a failed or killed one is not read as done', () => {
    const notice = (status: string, summary: string) =>
      [
        '<task-notification>',
        '<task-id>b1</task-id>',
        `<status>${status}</status>`,
        `<summary>${summary}</summary>`,
        '</task-notification>'
      ].join('\n')
    const ended = (status: string) =>
      nativeChatRelayTurnOf(
        user(notice(status, `Background command "build" ${status}`), { kind: 'task-notification' })
      )
    expect(ended('completed')).toMatchObject({ taskStatus: 'completed' })
    expect(ended('failed')).toMatchObject({ taskStatus: 'failed' })
    expect(ended('killed')).toMatchObject({ taskStatus: 'killed' })
    expect(
      nativeChatRelayTurnOf(user('<task-notification>\n</task-notification>'))?.taskStatus
    ).toBe(null)
  })

  it("folds Orca's brief, pasted as a human turn, to its task line", () => {
    expect(nativeChatRelayTurnOf(user(BRIEF, { kind: 'human' }))).toMatchObject({
      kind: 'dispatch-brief',
      summary: 'Continue ORCA-1687 from main.'
    })
  })

  it("keeps the person's own message, even one that quotes a brief", () => {
    expect(nativeChatRelayTurnOf(user('How is ORCA-1687 going?', { kind: 'human' }))).toBeNull()
    expect(nativeChatRelayTurnOf(user(`Why did you get this?\n${BRIEF}`))).toBeNull()
    expect(
      nativeChatRelayTurnOf(user('Lead: resume part 2a, then send me the captures.'))
    ).toBeNull()
  })

  it('folds a turn of another origin no person started, and leaves harness noise hidden', () => {
    expect(
      nativeChatRelayTurnOf(user('Deploy finished', { kind: 'channel', name: 'ci' }))
    ).toMatchObject({ kind: 'system', source: 'ci', summary: 'Deploy finished' })
    expect(
      nativeChatRelayTurnOf(user('<system-reminder>x</system-reminder>', { kind: 'system' }))
    ).toBeNull()
  })

  it('leaves assistant turns and tool results alone', () => {
    expect(nativeChatRelayTurnOf({ ...user(JEV_PROMPT), role: 'assistant' })).toBeNull()
    expect(
      nativeChatRelayTurnOf({
        ...user(JEV_PROMPT),
        blocks: [{ type: 'tool-result', output: JEV_PROMPT }]
      })
    ).toBeNull()
  })
})

describe('visibleNativeChatMessages', () => {
  it('keeps relays and the conversation, and drops harness noise', () => {
    const messages = [
      user('<system-reminder>context</system-reminder>', undefined, 'noise'),
      user(TASK_NOTIFICATION, { kind: 'task-notification' }, 'task'),
      user('How is it going?', { kind: 'human' }, 'ask')
    ]
    expect(visibleNativeChatMessages(messages).map((message) => message.id)).toEqual([
      'task',
      'ask'
    ])
  })
})

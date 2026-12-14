import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ClaudeSdkJournalProjector } from './claude-sdk-journal-projection'
import {
  claudeTranscriptRows,
  readClaudeTranscript,
  readClaudeTranscriptTitle,
  type ClaudeTranscriptRecord
} from './claude-transcript-history'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function projectsWith(sessionId: string, records: ClaudeTranscriptRecord[]): string {
  const root = mkdtempSync(join(tmpdir(), 'claude-projects-'))
  roots.push(root)
  mkdirSync(join(root, '-other-project'))
  mkdirSync(join(root, '-repo-wt'))
  writeFileSync(
    join(root, '-repo-wt', `${sessionId}.jsonl`),
    `${records.map((record) => JSON.stringify(record)).join('\n')}\nnot json\n`
  )
  return root
}

const user = (uuid: string, parentUuid: string | null, content: unknown, extra = {}) => ({
  type: 'user',
  uuid,
  parentUuid,
  message: { role: 'user', content },
  ...extra
})
const assistant = (uuid: string, parentUuid: string, content: unknown[]) => ({
  type: 'assistant',
  uuid,
  parentUuid,
  message: { id: 'msg-shared', role: 'assistant', content }
})

describe('readClaudeTranscript', () => {
  it('reads the branch that ends at the newest message, without rewound turns or sidechains', async () => {
    const root = projectsWith('claude-1', [
      { type: 'summary', summary: 'x' },
      user('u1', null, 'first question'),
      assistant('a1', 'u1', [{ type: 'text', text: 'first answer' }]),
      user('u-old', 'a1', 'rewound question'),
      assistant('a-old', 'u-old', [{ type: 'text', text: 'rewound answer' }]),
      user('side', 'a1', 'subagent prompt', { isSidechain: true }),
      { type: 'attachment', uuid: 'att', parentUuid: 'a1' },
      user('u2', 'att', 'second question'),
      assistant('a2', 'u2', [{ type: 'text', text: 'second answer' }])
    ])

    const records = await readClaudeTranscript(root, 'claude-1')

    expect(records.map((record) => record.uuid)).toEqual(['u1', 'a1', 'u2', 'a2'])
  })

  it('reads nothing for a conversation it cannot find or an id that names a path', async () => {
    const root = projectsWith('claude-2', [user('u1', null, 'hi')])

    await expect(readClaudeTranscript(root, 'claude-missing')).resolves.toEqual([])
    await expect(readClaudeTranscript(root, '../-repo-wt/claude-2')).resolves.toEqual([])
    await expect(readClaudeTranscript(join(root, 'absent'), 'claude-2')).resolves.toEqual([])
  })
})

describe('readClaudeTranscriptTitle', () => {
  it("reads the person's rename over Claude's newest generated title", async () => {
    const generated = projectsWith('claude-3', [
      user('u1', null, 'hi'),
      { type: 'ai-title', aiTitle: 'First guess' },
      { type: 'ai-title', aiTitle: '  Better title  ' }
    ])
    const renamed = projectsWith('claude-4', [
      { type: 'custom-title', customTitle: 'My name' },
      { type: 'ai-title', aiTitle: 'Generated later' }
    ])
    const untitled = projectsWith('claude-5', [user('u1', null, 'hi')])

    await expect(readClaudeTranscriptTitle(generated, 'claude-3')).resolves.toBe('Better title')
    await expect(readClaudeTranscriptTitle(renamed, 'claude-4')).resolves.toBe('My name')
    await expect(readClaudeTranscriptTitle(untitled, 'claude-5')).resolves.toBeNull()
  })
})

describe('claudeTranscriptRows', () => {
  it('writes each saved turn as the person and Claude saw it, closed', () => {
    const rows = claudeTranscriptRows(new ClaudeSdkJournalProjector(() => 5), [
      user('u1', null, 'list files'),
      assistant('a1', 'u1', [{ type: 'thinking', thinking: 'plan' }]),
      assistant('a2', 'a1', [{ type: 'text', text: 'Looking.' }]),
      assistant('a3', 'a2', [{ type: 'tool_use', id: 'call-1', name: 'Bash', input: { c: 'ls' } }]),
      user('r1', 'a3', [{ type: 'tool_result', tool_use_id: 'call-1', content: 'a.txt' }], {
        isMeta: true
      }),
      user('meta', 'r1', 'Caveat: injected', { isMeta: true }),
      user('out', 'meta', '<local-command-stdout>Set model</local-command-stdout>'),
      user('u2', 'out', [{ type: 'text', text: 'thanks' }])
    ])

    const final = new Map(rows.map((row) => [row.itemId, row.body]))
    expect([...final.keys()]).toEqual([
      'turn:u1',
      'u1',
      'a1:0',
      'a2:0',
      'tool:call-1',
      'turn:u2',
      'u2'
    ])
    expect(final.get('u1')).toMatchObject({ role: 'user', blocks: [{ text: 'list files' }] })
    expect(final.get('a1:0')).toMatchObject({ role: 'reasoning', state: 'completed' })
    expect(final.get('a2:0')).toMatchObject({ role: 'assistant', blocks: [{ text: 'Looking.' }] })
    expect(final.get('tool:call-1')).toMatchObject({
      name: 'Bash',
      state: 'completed',
      output: { head: 'a.txt' }
    })
    expect(final.get('turn:u1')).toMatchObject({ state: 'completed', outcome: 'success' })
    expect(final.get('turn:u2')).toMatchObject({ state: 'completed', outcome: 'success' })
  })

  it("does not show a plugin's prompt or a task's notice as the person's message", () => {
    const rows = claudeTranscriptRows(new ClaudeSdkJournalProjector(() => 5), [
      user('u1', null, 'start', { origin: { kind: 'human' } }),
      assistant('a1', 'u1', [{ type: 'text', text: 'started' }]),
      user('n1', 'a1', '<task-notification>done</task-notification>', {
        origin: { kind: 'task-notification' }
      }),
      assistant('a2', 'n1', [{ type: 'text', text: 'the task finished' }])
    ])

    const final = new Map(rows.map((row) => [row.itemId, row]))
    expect(final.has('n1')).toBe(false)
    expect(final.get('turn:u1')?.body).toMatchObject({ state: 'completed' })
    expect(final.get('a2:0')).toMatchObject({
      body: { blocks: [{ text: 'the task finished' }] },
      turnScope: { kind: 'thread' }
    })
  })

  it('stops showing a call the saved conversation never answered as running', () => {
    const rows = claudeTranscriptRows(new ClaudeSdkJournalProjector(() => 5), [
      user('u1', null, 'run it'),
      assistant('a1', 'u1', [{ type: 'tool_use', id: 'call-9', name: 'Bash', input: {} }])
    ])

    const final = new Map(rows.map((row) => [row.itemId, row.body]))
    expect(final.get('tool:call-9')).toMatchObject({ state: 'failed', endedAs: 'unverifiable' })
  })

  it('reads an interrupted turn as stopped', () => {
    const rows = claudeTranscriptRows(new ClaudeSdkJournalProjector(() => 5), [
      user('u1', null, 'long job'),
      user('stop', 'u1', '[Request interrupted by user]', { interruptedMessageId: 'msg-1' })
    ])

    expect(rows.at(-1)).toMatchObject({
      itemId: 'turn:u1',
      body: { state: 'interrupted', outcome: 'cancellation' }
    })
    expect(rows.some((row) => row.itemId === 'stop')).toBe(false)
  })

  it('times each restored turn from when the transcript saw it start and last work', () => {
    const at = (iso: string) => ({ timestamp: `2026-12-13T20:${iso}.000Z` })
    const rows = claudeTranscriptRows(new ClaudeSdkJournalProjector(() => 9e12), [
      user('u1', null, 'first', at('16:29')),
      { ...assistant('a1', 'u1', [{ type: 'text', text: 'one' }]), ...at('16:32') },
      user('u2', 'a1', 'second', at('18:25')),
      { ...assistant('a2', 'u2', [{ type: 'thinking', thinking: 'hm' }]), ...at('18:27') },
      { ...assistant('a3', 'a2', [{ type: 'text', text: 'two' }]), ...at('18:31') }
    ])

    const final = new Map(rows.map((row) => [row.itemId, row.body]))
    expect(final.get('turn:u1')).toMatchObject({
      startedAt: Date.parse('2026-12-13T20:16:29.000Z'),
      completedAt: Date.parse('2026-12-13T20:16:32.000Z')
    })
    expect(final.get('turn:u2')).toMatchObject({
      startedAt: Date.parse('2026-12-13T20:18:25.000Z'),
      completedAt: Date.parse('2026-12-13T20:18:31.000Z')
    })
  })

  it('restores a prompt that carried an image with the image, as a live send journals it', () => {
    const rows = claudeTranscriptRows(new ClaudeSdkJournalProjector(() => 5), [
      user(
        'u1',
        null,
        [
          { type: 'text', text: '[Image #1]  What two colors?' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }
        ],
        { promptId: 'p1' }
      ),
      user('src', 'u1', [{ type: 'text', text: '[Image: source: /pastes/a.png]' }], {
        promptId: 'p1',
        isMeta: true
      }),
      assistant('a1', 'src', [{ type: 'text', text: 'Red and blue.' }])
    ])

    const final = new Map(rows.map((row) => [row.itemId, row.body]))
    expect(final.get('u1')).toEqual({
      kind: 'message',
      role: 'user',
      blocks: [
        { type: 'text', text: '[Image #1]  What two colors?' },
        { type: 'image-ref', path: '/pastes/a.png' }
      ]
    })
    expect(final.has('src')).toBe(false)
  })

  it('ends a restored turn at its last reply, not at a local command run before the next prompt', () => {
    const at = (iso: string) => ({ timestamp: `2026-12-13T20:${iso}.000Z` })
    const rows = claudeTranscriptRows(new ClaudeSdkJournalProjector(() => 9e12), [
      user('u1', null, 'Reply with one word: pong', at('06:48')),
      { ...assistant('a1', 'u1', [{ type: 'text', text: 'pong' }]), ...at('06:52') },
      user('caveat', 'a1', '<local-command-caveat>Ran locally</local-command-caveat>', {
        isMeta: true,
        ...at('10:11')
      }),
      user('cmd', 'caveat', '<local-command-stdout>Set model</local-command-stdout>', at('10:11')),
      user('u2', 'cmd', 'Which model?', at('11:22')),
      { ...assistant('a2', 'u2', [{ type: 'text', text: 'Sonnet' }]), ...at('11:24') }
    ])

    const final = new Map(rows.map((row) => [row.itemId, row.body]))
    expect(final.get('turn:u1')).toMatchObject({
      completedAt: Date.parse('2026-12-13T20:06:52.000Z')
    })
  })

  it("reads a turn stopped with this CLI's cancel marker as interrupted, without its repair reply", () => {
    const at = (iso: string) => ({ timestamp: `2026-12-13T20:${iso}.000Z` })
    const rows = claudeTranscriptRows(new ClaudeSdkJournalProjector(() => 9e12), [
      user('u1', null, 'Write a long essay', at('27:11')),
      { ...assistant('a1', 'u1', [{ type: 'text', text: 'For as long as' }]), ...at('27:14') },
      user('stop', 'a1', [{ type: 'text', text: '[Request interrupted by user]' }], {
        interruptedByCancel: true,
        ...at('27:15')
      }),
      {
        type: 'assistant',
        uuid: 'repair',
        parentUuid: 'stop',
        ...at('33:39'),
        message: {
          id: 'synthetic-1',
          role: 'assistant',
          model: '<synthetic>',
          stop_reason: 'stop_sequence',
          stop_sequence: '',
          usage: { input_tokens: 0, output_tokens: 0 },
          content: [{ type: 'text', text: 'No response requested.' }]
        }
      },
      user('u2', 'repair', 'What did I ask first?', at('33:40')),
      { ...assistant('a2', 'u2', [{ type: 'text', text: 'an essay' }]), ...at('33:45') }
    ])

    const final = new Map(rows.map((row) => [row.itemId, row.body]))
    expect(final.get('turn:u1')).toMatchObject({
      state: 'interrupted',
      outcome: 'cancellation',
      completedAt: Date.parse('2026-12-13T20:27:15.000Z')
    })
    expect(final.get('turn:u2')).toMatchObject({ state: 'completed', outcome: 'success' })
    expect(final.has('stop')).toBe(false)
    expect(final.has('repair:0')).toBe(false)
    expect(
      [...final.values()].some(
        (body) =>
          body.kind === 'message' &&
          body.role === 'user' &&
          /interrupted/.test(JSON.stringify(body))
      )
    ).toBe(false)
  })
})

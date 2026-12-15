import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { openCodexAppServerConnection } from '../codex/app-server/codex-app-server-connection'
import { CodexStructuredSession } from './codex-structured-session'

const SCRIPTED_CLI = fileURLToPath(
  new URL('../codex/__fixtures__/codex-app-server-scripted-cli.mjs', import.meta.url)
)

let dir: string
const sessions: CodexStructuredSession[] = []

function makeSession(resumeFrom: string | null = null) {
  dir = mkdtempSync(join(tmpdir(), 'codex-chat-'))
  const threads: string[] = []
  const session = new CodexStructuredSession('s1', {
    open: openCodexAppServerConnection,
    launch: () => ({
      command: process.execPath,
      args: [SCRIPTED_CLI, 'app-server'],
      cwd: dir,
      env: {
        ...process.env,
        ORCA_AGENT_SESSION_ID: 's1',
        ORCA_CODEX_CONTRACT_REPORT_PATH: join(dir, 'report.json')
      }
    }),
    resumeFrom,
    onThread: (threadId) => threads.push(threadId)
  })
  sessions.push(session)
  return { session, threads }
}

function report(): { methods: string[]; turnInputs: unknown[]; approvalResponses: unknown[] } {
  return JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
}

function rows(session: CodexStructuredSession): AgentJournalRenderItem[] {
  return session.history({ direction: 'tail', limit: 200 }).items
}

function bodyOf(session: CodexStructuredSession, kind: string) {
  return rows(session).find((item) => item.body.kind === kind)?.body
}

afterEach(async () => {
  await Promise.all(sessions.splice(0).map((session) => session.close()))
  rmSync(dir, { recursive: true, force: true })
})

describe('CodexStructuredSession on the scripted app-server', () => {
  it('sends a turn and journals the user message, the turn, the streamed reply and the approval', async () => {
    const { session, threads } = makeSession()
    await session.send({ clientMessageId: 'c1', blocks: [{ type: 'text', text: 'hello' }] })
    expect(threads).toEqual(['wsl-lane-codex-thread'])
    await expect.poll(() => bodyOf(session, 'approval')).toBeTruthy()
    const texts = rows(session).flatMap((item) =>
      item.body.kind === 'message'
        ? item.body.blocks.flatMap((block) => (block.type === 'text' ? [block.text] : []))
        : []
    )
    expect(texts).toEqual(expect.arrayContaining(['hello', 'Guest codex reply.']))
    expect(bodyOf(session, 'turn')).toBeTruthy()
    expect(report().turnInputs).toEqual([[{ type: 'text', text: 'hello' }]])
    expect(report().methods).toEqual(
      expect.arrayContaining(['initialize', 'initialized', 'thread/start', 'turn/start'])
    )
  })

  it('sends an attached image as a local image Codex reads from disk', async () => {
    const { session } = makeSession()
    await session.send({
      clientMessageId: 'c1',
      blocks: [
        { type: 'text', text: 'look' },
        { type: 'image-ref', path: '/tmp/shot.png' }
      ]
    })
    expect(report().turnInputs).toEqual([
      [
        { type: 'text', text: 'look' },
        { type: 'localImage', path: '/tmp/shot.png' }
      ]
    ])
  })

  it('answers an approval with the decision the person picked', async () => {
    const { session } = makeSession()
    await session.send({ clientMessageId: 'c1', blocks: [{ type: 'text', text: 'hi' }] })
    await expect.poll(() => bodyOf(session, 'approval')).toBeTruthy()
    const approval = rows(session).find((item) => item.body.kind === 'approval')!
    const outcome = session.respondToPrompt(
      { itemId: approval.itemId, kind: 'approval', expectedRevision: approval.revision },
      { kind: 'option', optionId: 'decline' },
      'desktop'
    )
    expect(outcome).toBe('resolved')
    await expect.poll(() => report().approvalResponses).toEqual([{ decision: 'decline' }])
    const resolved = session.store.item(approval.itemId)!.body
    expect(resolved.kind === 'approval' && resolved.resolution.state).toBe('resolved')
  })

  it('refuses an answer for a revision the person did not see', async () => {
    const { session } = makeSession()
    await session.send({ clientMessageId: 'c1', blocks: [{ type: 'text', text: 'hi' }] })
    await expect.poll(() => bodyOf(session, 'approval')).toBeTruthy()
    const approval = rows(session).find((item) => item.body.kind === 'approval')!
    expect(
      session.respondToPrompt(
        { itemId: approval.itemId, kind: 'approval', expectedRevision: approval.revision + 5 },
        { kind: 'option', optionId: 'accept' },
        'desktop'
      )
    ).toBe('stale')
  })

  it('interrupts the running turn and ends it as interrupted', async () => {
    const { session } = makeSession()
    await session.send({ clientMessageId: 'c1', blocks: [{ type: 'text', text: 'hi' }] })
    await expect.poll(() => session.working).toBe(true)
    expect(await session.cancel()).toBe(true)
    await expect.poll(() => session.working).toBe(false)
    expect(report().methods).toContain('turn/interrupt')
  })

  it('resumes a saved thread instead of starting one', async () => {
    const { session } = makeSession('wsl-lane-codex-thread')
    await session.restoreHistory()
    expect(report().methods).toEqual(expect.arrayContaining(['thread/resume', 'thread/turns/list']))
    expect(report().methods).not.toContain('thread/start')
  })

  it('reads the model Codex reports and the models its account lists', async () => {
    const { session } = makeSession()
    await session.send({ clientMessageId: 'c1', blocks: [{ type: 'text', text: 'hi' }] })
    await expect.poll(() => session.readOptions().models.map((m) => m.id)).toEqual(['lane-model'])
    expect(session.readOptions().current.model).toBe('lane-model')
  })

  it('lets an idle chat go on an account switch so the next turn resumes on the new account', async () => {
    const { session } = makeSession()
    await session.send({ clientMessageId: 'c1', blocks: [{ type: 'text', text: 'hi' }] })
    await session.cancel()
    await expect.poll(() => session.working).toBe(false)
    expect(await session.releaseForAccountSwitch()).toBe(true)
    await session.send({ clientMessageId: 'c2', blocks: [{ type: 'text', text: 'again' }] })
    expect(report().methods).toContain('thread/resume')
  })
})

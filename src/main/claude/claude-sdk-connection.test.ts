import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it } from 'vitest'
import { openClaudeSdkConnection, type ClaudeSdkConnectionLaunch } from './claude-sdk-connection'
import { ClaudeSdkUserMessageQueue } from './claude-sdk-user-message-queue'

const FAKE_CLI = join(__dirname, '__tests__', 'fake-claude-stream-json-cli.mjs')

describe('openClaudeSdkConnection', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  function launch(env: Record<string, string>): ClaudeSdkConnectionLaunch {
    const cwd = mkdtempSync(join(tmpdir(), 'orca-sdk-connection-'))
    dirs.push(cwd)
    const base: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined) {
        base[key] = value
      }
    }
    return {
      cwd,
      env: { ...base, ...env },
      pathToClaudeCodeExecutable: FAKE_CLI,
      options: { executable: 'node', settingSources: [] }
    }
  }

  function resultsOf(messages: SDKMessage[]): string[] {
    return messages.flatMap((message) =>
      message.type === 'result' && message.subtype === 'success' ? [message.result] : []
    )
  }

  it('keeps one session open across turns and closes it cleanly', async () => {
    const messages: SDKMessage[] = []
    const connection = await openClaudeSdkConnection(
      launch({ FAKE_CLAUDE_ECHO: '1' }),
      { onMessage: (message) => messages.push(message) },
      { closeGraceMs: 20_000 }
    )
    connection.send('first')
    await expect.poll(() => resultsOf(messages)).toEqual(['echo:first'])
    connection.send('second')
    await expect.poll(() => resultsOf(messages)).toEqual(['echo:first', 'echo:second'])
    const started = Date.now()
    await expect(connection.close()).resolves.toEqual({ kind: 'closed' })
    // Why: well under the grace period, so the CLI exited on stdin closing, not by force.
    expect(Date.now() - started).toBeLessThan(10_000)
    expect(() => connection.send('third')).toThrow(/closed/)
  })

  it('reports a CLI that exits at launch with its stderr', async () => {
    const connection = await openClaudeSdkConnection(
      launch({ FAKE_CLAUDE_EXIT: '3', FAKE_CLAUDE_STDERR: 'not logged in\n' }),
      { onMessage: () => {} }
    )
    connection.send('hello')
    const end = await connection.ended
    expect(end.kind).toBe('failed')
    expect(end.kind === 'failed' ? end.message : '').toContain('not logged in')
  })

  it('stops a CLI that ignores stdin closing once the grace period ends', async () => {
    const connection = await openClaudeSdkConnection(
      launch({ FAKE_CLAUDE_ECHO: '1', FAKE_CLAUDE_IGNORE_EOF: '1' }),
      { onMessage: () => {} },
      { closeGraceMs: 200 }
    )
    connection.send('hello')
    const started = Date.now()
    await connection.close()
    const took = Date.now() - started
    expect(took).toBeGreaterThanOrEqual(190)
    expect(took).toBeLessThan(10_000)
  })

  it('sends MCP servers over stdin, never on the CLI argv', async () => {
    const messages: SDKMessage[] = []
    const base = launch({})
    const connection = await openClaudeSdkConnection(
      {
        ...base,
        options: {
          ...base.options,
          mcpServers: { orca: { type: 'stdio', command: 'orca-mcp', env: { TOKEN: 'secret' } } }
        }
      },
      { onMessage: (message) => messages.push(message) }
    )
    connection.send('report')
    await expect.poll(() => resultsOf(messages)).toHaveLength(1)
    await connection.close()
    const report = JSON.parse(resultsOf(messages)[0] ?? '{}') as { argv: string[] }
    expect(report.argv.join(' ')).not.toContain('secret')
    expect(report.argv).not.toContain('--mcp-config')
  })
})

describe('ClaudeSdkUserMessageQueue', () => {
  const message = (text: string): SDKUserMessage => ({
    type: 'user',
    message: { role: 'user', content: text },
    parent_tool_use_id: null
  })

  it('yields messages pushed before and while it waits, then ends', async () => {
    const queue = new ClaudeSdkUserMessageQueue()
    queue.push(message('a'))
    const seen: unknown[] = []
    const reading = (async () => {
      for await (const next of queue.messages()) {
        seen.push(next.message.content)
      }
    })()
    await expect.poll(() => seen).toEqual(['a'])
    queue.push(message('b'))
    queue.end()
    await reading
    expect(seen).toEqual(['a', 'b'])
  })
})

describe('openClaudeSdkConnection content and control', () => {
  function stubSdk() {
    const prompts: SDKUserMessage[] = []
    const control = { interrupt: async () => undefined, setModel: async () => undefined }
    const loadSdk = async () => ({
      query: (({ prompt }: { prompt: AsyncIterable<SDKUserMessage> }) => {
        void (async () => {
          for await (const message of prompt) {
            prompts.push(message)
          }
        })()
        return Object.assign(
          {
            [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) })
          },
          control
        )
      }) as never
    })
    return { prompts, control, loadSdk }
  }

  it('sends image blocks with a steer priority as one user message', async () => {
    const sdk = stubSdk()
    const connection = await openClaudeSdkConnection(
      { cwd: '/w', env: {}, pathToClaudeCodeExecutable: 'claude' },
      { onMessage: () => {} },
      { loadSdk: sdk.loadSdk }
    )
    const content = [
      { type: 'text' as const, text: 'look' },
      {
        type: 'image' as const,
        source: { type: 'base64' as const, media_type: 'image/png' as const, data: 'AAAA' }
      }
    ]

    connection.sendContent(content, 'now')

    await expect
      .poll(() => sdk.prompts)
      .toEqual([
        {
          type: 'user',
          message: { role: 'user', content },
          parent_tool_use_id: null,
          priority: 'now'
        }
      ])
    expect(connection.control.setModel).toBe(sdk.control.setModel)
  })
})

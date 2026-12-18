// A stand-in Claude CLI for SDK tests: answers control requests, and answers each user message with
// a result whose text is a JSON report of its launch env and argv, or the message itself (ECHO).
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline'

const emit = (frame) => process.stdout.write(`${JSON.stringify(frame)}\n`)
const sessionId = '00000000-0000-4000-8000-000000000001'

process.stderr.write(process.env.FAKE_CLAUDE_STDERR ?? '')
if (process.env.FAKE_CLAUDE_EXIT) {
  process.exit(Number(process.env.FAKE_CLAUDE_EXIT))
}

const textOf = (content) =>
  typeof content === 'string'
    ? content
    : (content ?? []).map((block) => (block.type === 'text' ? block.text : '')).join('')

let turns = 0
let answerAsk = null
createInterface({ input: process.stdin }).on('line', (line) => {
  let frame
  try {
    frame = JSON.parse(line)
  } catch {
    return
  }
  if (frame.type === 'control_response' && answerAsk) {
    answerAsk(frame.response?.response ?? {})
    answerAsk = null
    return
  }
  if (frame.type === 'control_request') {
    emit({
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: frame.request_id,
        response: {
          commands: [],
          models: [],
          ...(frame.request?.subtype === 'initialize' ? { mcp_servers_applied: true } : {})
        }
      }
    })
    return
  }
  if (frame.type !== 'user') {
    return
  }
  // FAKE_CLAUDE_ASK_TOOL: ask the host to allow a Bash call, then report its decision as the result.
  if (process.env.FAKE_CLAUDE_ASK_TOOL) {
    answerAsk = (decision) => {
      const said = `permission:${decision.behavior}:${decision.message ?? ''}`
      emit({
        type: 'assistant',
        message: { id: 'msg_ask', role: 'assistant', content: [{ type: 'text', text: said }] },
        parent_tool_use_id: null,
        session_id: sessionId,
        uuid: '00000000-0000-4000-8000-000000000201'
      })
      emitResult(said)
    }
    emit({
      type: 'control_request',
      request_id: 'ask-1',
      request: {
        subtype: 'can_use_tool',
        tool_name: 'Bash',
        input: { command: 'ls' },
        tool_use_id: 'tool-1',
        permission_suggestions: []
      }
    })
    return
  }
  // FAKE_CLAUDE_ASSISTANT: answer like a real session, an init frame once, then an assistant message.
  if (process.env.FAKE_CLAUDE_ASSISTANT) {
    turns += 1
    if (turns === 1) {
      emit({
        type: 'system',
        subtype: 'init',
        session_id: sessionId,
        slash_commands: ['compact', 'review'],
        uuid: '00000000-0000-4000-8000-000000000003'
      })
    }
    emit({
      type: 'assistant',
      message: {
        id: `msg_${turns}`,
        role: 'assistant',
        content: [{ type: 'text', text: `answer:${textOf(frame.message?.content)}` }]
      },
      parent_tool_use_id: null,
      session_id: sessionId,
      uuid: `00000000-0000-4000-8000-00000000010${turns}`
    })
  }
  emitResult(
    process.env.FAKE_CLAUDE_ECHO
      ? `echo:${textOf(frame.message?.content)}`
      : JSON.stringify(report())
  )
})

const report = () => ({
  argv: process.argv.slice(2),
  claudeConfigDir: process.env.CLAUDE_CONFIG_DIR ?? null,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? null,
  claudeCodeSessionId: process.env.CLAUDE_CODE_SESSION_ID ?? null,
  entrypoint: process.env.CLAUDE_CODE_ENTRYPOINT ?? null,
  // The pkill a Bash tool call would run with this env (ORCA-1799).
  pkill:
    process.platform === 'win32'
      ? null
      : spawnSync('/bin/sh', ['-c', 'command -v pkill'], { encoding: 'utf8' }).stdout.trim() || null
})

function emitResult(result) {
  emit({
    type: 'result',
    subtype: 'success',
    is_error: false,
    duration_ms: 1,
    duration_api_ms: 1,
    num_turns: 1,
    result,
    session_id: sessionId,
    total_cost_usd: 0,
    usage: { input_tokens: 0, output_tokens: 0 },
    modelUsage: {},
    permission_denials: [],
    uuid: '00000000-0000-4000-8000-000000000002'
  })
}
process.stdin.on('end', () => {
  if (process.env.FAKE_CLAUDE_IGNORE_EOF) {
    setInterval(() => {}, 1_000_000)
    return
  }
  process.exit(0)
})

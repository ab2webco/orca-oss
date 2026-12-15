import { describe, expect, it } from 'vitest'
import {
  applyAgentPermissionMode,
  resolveAgentPermissionModeSummary,
  resolveNonAutoAgentPermissionMode,
  resolveTuiAgentPermissionMode,
  YOLO_TUI_AGENT_ARGS,
  YOLO_TUI_AGENT_ENV
} from './tui-agent-permissions'

describe('tui agent permissions', () => {
  it('recognizes the current default profile as yolo', () => {
    expect(
      resolveAgentPermissionModeSummary({
        agentDefaultArgs: YOLO_TUI_AGENT_ARGS,
        agentDefaultEnv: YOLO_TUI_AGENT_ENV
      })
    ).toBe('yolo')
  })

  it('recognizes an empty profile as manual', () => {
    expect(resolveAgentPermissionModeSummary({ agentDefaultArgs: {}, agentDefaultEnv: {} })).toBe(
      'manual'
    )
  })

  it('preserves custom agent arguments when applying manual mode', () => {
    const result = applyAgentPermissionMode({
      mode: 'manual',
      agentDefaultArgs: {
        claude: '--dangerously-skip-permissions',
        codex: '--model gpt-5'
      },
      agentDefaultEnv: YOLO_TUI_AGENT_ENV
    })

    expect(result.agentDefaultArgs.claude).toBe('')
    expect(result.agentDefaultArgs.codex).toBe('--model gpt-5')
    expect(result.agentDefaultEnv.goose).toEqual({})
  })

  it('leaves an agent with custom arguments out of the summary, as bulk changes leave it alone', () => {
    expect(
      resolveAgentPermissionModeSummary({
        agentDefaultArgs: {
          ...YOLO_TUI_AGENT_ARGS,
          codex: '--model gpt-5'
        },
        agentDefaultEnv: YOLO_TUI_AGENT_ENV
      })
    ).toBe('yolo')
  })

  it('reports Approve for me once every agent that has it uses it, and keeps the others', () => {
    const updates = applyAgentPermissionMode({
      mode: 'auto',
      agentDefaultArgs: {},
      agentDefaultEnv: {}
    })
    expect(updates.agentDefaultArgs.claude).toBe('--permission-mode auto')
    expect(updates.agentDefaultArgs.codex).toBe('--approve-for-me')
    expect(updates.agentDefaultArgs.gemini).toBeUndefined()
    expect(resolveAgentPermissionModeSummary(updates)).toBe('auto')
    expect(resolveNonAutoAgentPermissionMode(updates)).toBe('manual')
  })

  it('turns Approve for me back into Full access', () => {
    const auto = applyAgentPermissionMode({
      mode: 'auto',
      agentDefaultArgs: {},
      agentDefaultEnv: {}
    })
    const yolo = applyAgentPermissionMode({ mode: 'yolo', ...auto })
    expect(yolo.agentDefaultArgs.claude).toBe('--dangerously-skip-permissions')
    expect(resolveAgentPermissionModeSummary(yolo)).toBe('yolo')
  })

  it('resolves a claude-zai yolo launch with the claude skip-permissions flag', () => {
    expect(YOLO_TUI_AGENT_ARGS['claude-zai']).toBe('--dangerously-skip-permissions')
    expect(
      resolveTuiAgentPermissionMode({
        agent: 'claude-zai',
        agentArgs: YOLO_TUI_AGENT_ARGS['claude-zai'],
        agentEnv: {}
      })
    ).toBe('yolo')
  })

  it('resolves one Codex yolo launch as yolo', () => {
    expect(
      resolveTuiAgentPermissionMode({
        agent: 'codex',
        agentArgs: YOLO_TUI_AGENT_ARGS.codex,
        agentEnv: {}
      })
    ).toBe('yolo')
  })

  it('resolves one empty Codex launch as manual', () => {
    expect(resolveTuiAgentPermissionMode({ agent: 'codex', agentArgs: '', agentEnv: {} })).toBe(
      'manual'
    )
  })

  it('resolves custom Codex permission arguments as mixed', () => {
    expect(
      resolveTuiAgentPermissionMode({
        agent: 'codex',
        agentArgs: '--ask-for-approval on-request',
        agentEnv: {}
      })
    ).toBe('mixed')
  })

  it('resolves env-driven yolo launches', () => {
    expect(
      resolveTuiAgentPermissionMode({
        agent: 'goose',
        agentArgs: '',
        agentEnv: YOLO_TUI_AGENT_ENV.goose
      })
    ).toBe('yolo')
  })
})

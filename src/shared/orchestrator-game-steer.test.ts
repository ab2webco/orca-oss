import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FakeClaude } from './__tests__/fake-claude-model-tui'
import type { GameSteerCall } from './claude-model-rpc-driver'
import { claudeSteerModelOf } from './claude-model-steer-target'
import {
  composerLineOf,
  gameSteerOutcomeText,
  gameSteerStateOfPhase,
  runGameSteer,
  type GameSteerRequest,
  type GameSteerSubject
} from './orchestrator-game-steer'

const CLIENT = { id: 'orca-cli', type: 'desktop' as const }
const FAST = { pollMs: 1, settleMaxMs: 20, pickerWaitMs: 200 }
const ACCOUNT_SETTINGS = '{"model":"opus","effortLevel":"high"}'

type Sent = { terminal?: unknown; text?: unknown; enter?: unknown; agentPrompt?: unknown }

/** A member pane over the runtime: `terminal.send` types into the fake Claude, `terminal.read` draws it. */
function paneOf(cli: FakeClaude | null, sent: Sent[]): GameSteerCall {
  return async <T>(method: string, params: Record<string, unknown>): Promise<T> => {
    if (method === 'terminal.read') {
      const screen = (cli?.screen() ?? '').split('\n').filter((line) => line.trim())
      return { terminal: { screen } } as T
    }
    if (method === 'terminal.send') {
      sent.push(params)
      cli?.input(`${String(params.text ?? '')}${params.enter ? '\r' : ''}`)
      return { send: { handle: params.terminal, accepted: true, bytesWritten: 1 } } as T
    }
    throw new Error(`unexpected ${method}`)
  }
}

const member = (over: Partial<GameSteerSubject> = {}): GameSteerSubject => ({
  state: 'idle',
  agentType: 'claude',
  terminalHandle: 'term_member',
  ...over
})

const steer = (call: GameSteerCall, subject: GameSteerSubject, request: GameSteerRequest) =>
  runGameSteer(call, subject, request, CLIENT, FAST)

describe('game say (ORCA-1672)', () => {
  it("types the text into the member's pane as an agent prompt, even mid-turn", async () => {
    const sent: Sent[] = []
    const outcome = await steer(paneOf(null, sent), member({ state: 'working' }), {
      verb: 'say',
      text: 'Rebase on main before you push'
    })
    expect(outcome).toEqual({ verb: 'say', done: true })
    expect(sent).toEqual([
      {
        terminal: 'term_member',
        text: 'Rebase on main before you push',
        enter: true,
        agentPrompt: true,
        client: CLIENT
      }
    ])
  })

  it('sends nothing while the member waits on a question or dialog', async () => {
    const sent: Sent[] = []
    const outcome = await steer(paneOf(null, sent), member({ state: 'waiting' }), {
      verb: 'say',
      text: 'yes'
    })
    expect(outcome).toMatchObject({ done: false, reason: 'waiting' })
    expect(sent).toEqual([])
  })

  it('refuses a member whose agent is gone, or with no terminal', async () => {
    const sent: Sent[] = []
    const call = paneOf(null, sent)
    expect(await steer(call, member({ state: 'gone' }), { verb: 'say', text: 'hi' })).toMatchObject(
      { reason: 'gone' }
    )
    expect(
      await steer(call, member({ terminalHandle: null }), { verb: 'say', text: 'hi' })
    ).toMatchObject({ reason: 'no-terminal' })
    expect(sent).toEqual([])
  })
})

describe('game interrupt (ORCA-1672)', () => {
  it('sends one raw Esc with no Enter to a working member', async () => {
    const sent: Sent[] = []
    const outcome = await steer(paneOf(null, sent), member({ state: 'working' }), {
      verb: 'interrupt'
    })
    expect(outcome).toEqual({ verb: 'interrupt', done: true })
    expect(sent).toEqual([{ terminal: 'term_member', text: '\u001b', client: CLIENT }])
  })

  it('sends nothing to a member that is not working', async () => {
    const sent: Sent[] = []
    for (const state of ['idle', 'waiting', 'limited'] as const) {
      expect(
        await steer(paneOf(null, sent), member({ state }), { verb: 'interrupt' })
      ).toMatchObject({ done: false, reason: 'not-working' })
    }
    expect(sent).toEqual([])
  })
})

describe('a member no fresh hook confirms (ORCA-1672 review)', () => {
  it('reads unknown as live but unconfirmed, the same for the CLI and the card', () => {
    expect(gameSteerStateOfPhase('unknown')).toBe('unknown')
    expect(gameSteerStateOfPhase('needs-you')).toBe('waiting')
    expect(gameSteerStateOfPhase('asleep')).toBe('gone')
    expect(gameSteerStateOfPhase('finished')).toBe('gone')
    expect(gameSteerStateOfPhase(undefined)).toBe('gone')
  })

  it('interrupts it with one Esc and takes a message, but refuses a model switch with why', async () => {
    const sent: Sent[] = []
    const call = paneOf(null, sent)
    const subject = member({ state: 'unknown' })
    expect(await steer(call, subject, { verb: 'interrupt' })).toEqual({
      verb: 'interrupt',
      done: true
    })
    expect(await steer(call, subject, { verb: 'say', text: 'status?' })).toEqual({
      verb: 'say',
      done: true
    })
    const model = await steer(call, subject, { verb: 'model', model: 'opus', effort: null })
    expect(model).toEqual({ verb: 'model', done: false, reason: 'unconfirmed' })
    expect(sent.map((one) => one.text)).toEqual(['\u001b', 'status?'])
    expect(gameSteerOutcomeText(model, { verb: 'model', model: 'opus', effort: null })).toMatch(
      /no fresh hook/
    )
  })
})

describe('game model (ORCA-1672)', () => {
  let dir: string
  let settings: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-1672-'))
    settings = join(dir, 'settings.json')
    writeFileSync(settings, ACCOUNT_SETTINGS)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it("switches the member's model and effort for its session only", async () => {
    const cli = new FakeClaude(settings)
    const sent: Sent[] = []
    const outcome = await steer(paneOf(cli, sent), member(), {
      verb: 'model',
      model: 'claude-sonnet-5-5',
      effort: 'low'
    })
    expect(outcome).toEqual({ verb: 'model', done: true })
    // Why: an agent prompt would renew the member's completed dispatch as a lead's follow-up.
    expect(sent.some((one) => one.agentPrompt)).toBe(false)
    expect(sent.slice(0, 2).map((one) => one.text)).toEqual(['/model', '\r'])
    expect(cli.session).toEqual({ model: 'Sonnet', effort: 'low' })
    expect(cli.picker).toBeNull()
    expect(readFileSync(settings, 'utf8')).toBe(ACCOUNT_SETTINGS)
  })

  it('refuses over a half-typed draft, takes back its own `/model` and submits nothing', async () => {
    const cli = new FakeClaude(settings)
    cli.line = 'half a thought'
    const sent: Sent[] = []
    const outcome = await steer(paneOf(cli, sent), member(), {
      verb: 'model',
      model: 'haiku',
      effort: null
    })
    expect(outcome).toEqual({ verb: 'model', done: false, reason: 'draft' })
    expect(sent.some((one) => String(one.text).includes('\r'))).toBe(false)
    expect(cli.line).toBe('half a thought')
    expect(cli.session.model).toBe('Opus')
    expect(readFileSync(settings, 'utf8')).toBe(ACCOUNT_SETTINGS)
  })

  it('leaves a turn that took `/model` as a prompt running: no picker, so no Esc (review of #1945)', async () => {
    const cli = new FakeClaude(settings)
    // Why busy with an idle card: the member started a turn after Orca last read its phase.
    cli.busy = true
    const sent: Sent[] = []
    const outcome = await steer(paneOf(cli, sent), member(), {
      verb: 'model',
      model: 'haiku',
      effort: null
    })
    expect(outcome).toEqual({ verb: 'model', done: false, reason: 'no-picker' })
    expect(cli.queued).toEqual(['/model'])
    expect(cli.interrupts).toBe(0)
    expect(sent.map((one) => one.text)).not.toContain('\u001b')
  })

  it('names a screen with no prompt line as that, not as an Orca to update (review of #1945)', async () => {
    const sent: Sent[] = []
    const call: GameSteerCall = async <T>(method: string, params: Record<string, unknown>) => {
      if (method === 'terminal.read') {
        return { terminal: { screen: ['✻ Compacting conversation…'] } } as T
      }
      sent.push(params)
      return { send: { handle: params.terminal, accepted: true, bytesWritten: 1 } } as T
    }
    const outcome = await steer(call, member(), { verb: 'model', model: 'haiku', effort: null })
    expect(outcome).toEqual({ verb: 'model', done: false, reason: 'no-prompt' })
    expect(sent.map((one) => one.text)).toEqual(['/model', '\u007f'.repeat(6)])
    expect(
      gameSteerOutcomeText(outcome, { verb: 'model', model: 'haiku', effort: null })
    ).not.toMatch(/update Orca/)
  })

  it("reads the prompt line from Claude's screen, boxed or not, never a picker row", () => {
    expect(composerLineOf('older output\n❯ /model\n')).toBe('/model')
    expect(composerLineOf('│ > draft/model          │')).toBe('draft/model')
    expect(composerLineOf('❯ \n  ❯ 2. Opus ✔')).toBe('')
    expect(composerLineOf(null)).toBeNull()
  })

  it('refuses a full id whose family row serves another version, and closes the picker', async () => {
    const cli = new FakeClaude(settings)
    const outcome = await steer(paneOf(cli, []), member(), {
      verb: 'model',
      model: 'claude-opus-4-1',
      effort: null
    })
    expect(outcome).toEqual({ verb: 'model', done: false, reason: 'version', detail: '5.5' })
    expect(cli.session).toEqual({ model: 'Opus', effort: 'medium' })
    expect(cli.picker).toBeNull()
    expect(readFileSync(settings, 'utf8')).toBe(ACCOUNT_SETTINGS)
  })

  it('refuses without the session-only key, so the account default is never saved', async () => {
    const cli = new FakeClaude(settings, false)
    const outcome = await steer(paneOf(cli, []), member(), {
      verb: 'model',
      model: 'haiku',
      effort: null
    })
    expect(outcome).toMatchObject({ done: false, reason: 'no-session-key' })
    expect(cli.session.model).toBe('Opus')
    expect(readFileSync(settings, 'utf8')).toBe(ACCOUNT_SETTINGS)
  })

  it('refuses a Codex member, a working one and a bad model or effort before typing anything', async () => {
    const sent: Sent[] = []
    const call = paneOf(null, sent)
    const opus = { verb: 'model', model: 'opus', effort: null } as const
    expect(await steer(call, member({ agentType: 'codex' }), opus)).toMatchObject({
      reason: 'not-claude'
    })
    expect(await steer(call, member({ state: 'working' }), opus)).toMatchObject({
      reason: 'working'
    })
    expect(await steer(call, member(), { ...opus, model: 'gpt-5.5' })).toMatchObject({
      reason: 'bad-model'
    })
    expect(await steer(call, member(), { ...opus, effort: 'turbo' })).toMatchObject({
      reason: 'bad-effort'
    })
    expect(sent).toEqual([])
  })
})

describe('claudeSteerModelOf', () => {
  it('reads full ids and picker aliases into the row they land on', () => {
    expect(claudeSteerModelOf('claude-opus-5-5')).toEqual({
      id: 'claude-opus-5-5',
      label: 'Opus',
      version: '5.5'
    })
    expect(claudeSteerModelOf('claude-sonnet-4-5-20250929')).toMatchObject({
      label: 'Sonnet',
      version: '4.5'
    })
    expect(claudeSteerModelOf('claude-opus-5-5[1m]')).toMatchObject({
      label: 'Opus (1M context)'
    })
    expect(claudeSteerModelOf('haiku')).toEqual({ id: 'haiku', label: 'Haiku', version: null })
    expect(claudeSteerModelOf('default')).toMatchObject({ label: 'Default' })
    expect(claudeSteerModelOf('gpt-5.5')).toBeNull()
  })
})

describe('gameSteerOutcomeText', () => {
  it('names the session-only switch and every refusal in words', () => {
    const request = { verb: 'model', model: 'opus', effort: 'high' } as const
    expect(gameSteerOutcomeText({ verb: 'model', done: true }, request)).toBe(
      'switched to opus at high effort for this session; the account default is unchanged'
    )
    expect(
      gameSteerOutcomeText(
        { verb: 'interrupt', done: false, reason: 'not-working' },
        {
          verb: 'interrupt'
        }
      )
    ).toBe('nothing to interrupt: it is not working; nothing was sent')
  })
})

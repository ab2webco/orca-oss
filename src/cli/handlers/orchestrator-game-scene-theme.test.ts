import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_SCENE_TEMPLATE } from '../../shared/orchestrator-game-scene-authoring'
import type { RuntimeClient } from '../runtime-client'
import { RuntimeClientError } from '../runtime/types'
import { ORCHESTRATOR_GAME_SCENE_THEME_HANDLERS } from './orchestrator-game-scene-theme'
import { ORCHESTRATOR_GAME_SCENE_HANDLERS } from './orchestrator-game-scenes'

const saved = { ...process.env }
let out = ''

beforeEach(() => {
  out = ''
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out += String(chunk)
    return true
  })
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    out += `${String(line)}\n`
  })
  process.env.ORCA_WORKTREE_ID = 'w1'
  process.env.ORCA_TERMINAL_HANDLE = 'term_1'
  process.exitCode = undefined
})

afterEach(() => {
  process.env = { ...saved }
  process.exitCode = undefined
  vi.restoreAllMocks()
})

const clientAnswering = (applied: string | null) => {
  const calls: [string, unknown][] = []
  const client = {
    call: async (method: string, params: unknown) => {
      calls.push([method, params])
      const theme = (params as { theme?: string | null }).theme
      return { ok: true, result: { stored: theme ?? null, applied: theme ?? applied } }
    }
  } as unknown as RuntimeClient
  return { client, calls }
}

const theme = (client: RuntimeClient, said: string) =>
  ORCHESTRATOR_GAME_SCENE_THEME_HANDLERS['game scene theme']({
    flags: new Map([['theme', said]]),
    client,
    cwd: '/tmp',
    json: false
  })

describe('orca game scene theme', () => {
  it("stores a name for the calling pane's project", async () => {
    const { client, calls } = clientAnswering(null)

    await theme(client, ' Autumn ')

    expect(calls).toEqual([
      ['game.sceneTheme', { theme: 'Autumn', worktreeId: 'w1', terminalHandle: 'term_1' }]
    ])
    expect(out).toContain('Scene theme Autumn saved for this project (this machine)')
  })

  it("clears this machine's choice with none, and says when orca.yaml's still applies", async () => {
    const back = clientAnswering(null)
    await theme(back.client, 'NONE')
    expect(back.calls[0]?.[1]).toMatchObject({ theme: null })
    expect(out).toContain('the day rotation picks one')

    out = ''
    await theme(clientAnswering('Frost').client, 'none')
    expect(out).toContain("orca.yaml's Frost still applies")
  })

  it('refuses an empty name without calling Orca', async () => {
    const { client, calls } = clientAnswering(null)

    await expect(theme(client, '  ')).rejects.toThrow(/plain for its plain look, or none/)
    expect(calls).toEqual([])
  })

  it("passes on the host's refusal of a name the scene lacks, so the command fails", async () => {
    const refusal =
      'orchestratorGame.sceneTheme Bogus is not a theme of scene quest (it has Autumn)'
    const client = {
      call: async () => {
        throw new RuntimeClientError('invalid_argument', refusal)
      }
    } as unknown as RuntimeClient

    await expect(theme(client, 'Bogus')).rejects.toMatchObject({
      code: 'invalid_argument',
      message: refusal
    })
    expect(out).not.toContain('saved')
  })

  it("says the host's Orca is too old when it has no game.sceneTheme", async () => {
    const client = {
      call: async () => {
        throw new RuntimeClientError('method_not_found', 'Unknown method: game.sceneTheme')
      }
    } as unknown as RuntimeClient

    await expect(theme(client, 'Autumn')).rejects.toMatchObject({
      code: 'method_not_supported',
      message: expect.stringMatching(/^This host's Orca is too old for scene theme/)
    })
  })
})

describe("orca game scene validate and the project's theme", () => {
  let dir = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-scene-theme-cli-'))
    const themes = [{ name: { en: 'Autumn', es: 'Otoño' }, weight: 0.4, look: { near: '#b8742f' } }]
    writeFileSync(
      join(dir, 'themed.json'),
      JSON.stringify({ ...JSON.parse(ORCHESTRATOR_GAME_SCENE_TEMPLATE), themes })
    )
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const validate = (client: RuntimeClient, json = false) =>
    ORCHESTRATOR_GAME_SCENE_HANDLERS['game scene validate']({
      flags: new Map([['file', 'themed.json']]),
      client,
      cwd: dir,
      json
    })

  it('notes a chosen name the file lacks, lists its themes, and still passes', async () => {
    const { client, calls } = clientAnswering('Frost')

    await validate(client)

    expect(calls).toEqual([['game.sceneTheme', { worktreeId: 'w1', terminalHandle: 'term_1' }]])
    expect(out).toContain('themed.json: valid')
    expect(out).toContain(
      "note: orchestratorGame.sceneTheme Frost is not one of this scene's themes (Autumn); the day rotation picks one"
    )
    expect(process.exitCode).toBeUndefined()
  })

  it('carries the note in --json', async () => {
    await validate(clientAnswering('Frost').client, true)
    expect(JSON.parse(out)).toMatchObject({ valid: true, issues: [], notes: [expect.any(String)] })
  })

  it('says nothing for a theme the file has, plain, or no choice', async () => {
    for (const applied of ['otoño', 'Plain', null]) {
      out = ''
      await validate(clientAnswering(applied).client, true)
      expect(JSON.parse(out)).toEqual({ file: 'themed.json', valid: true, issues: [] })
    }
  })

  it('stays offline outside an Orca pane', async () => {
    delete process.env.ORCA_WORKTREE_ID
    delete process.env.ORCA_TERMINAL_HANDLE
    const { client, calls } = clientAnswering('Frost')

    await validate(client)

    expect(calls).toEqual([])
    expect(out).not.toContain('note:')
  })
})

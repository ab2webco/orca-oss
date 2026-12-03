import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildClaudeAgentTeamsLaunchPlan,
  ensureClaudeAgentTeamsShimDir,
  resolveClaudeAgentTeamsShimBin,
  windowsClaudeAgentTeamsShimScript,
  type RunningOrcaApp
} from './claude-agent-teams-shim-env'
import { buildAgentResumeStartupPlan } from '../../shared/tui-agent-startup'
import { addClaudeTeammateModeAuto } from '../../shared/claude-agent-teams-tmux-compat'
import { leadResumeArgsOf } from './orchestrator-game-lead-sessions'

// Why: a packaged app without its bundled launcher is the only build that still searches PATH.
const packaged: RunningOrcaApp = {
  isPackaged: true,
  userDataPath: join(tmpdir(), 'orca-no-user-data'),
  resourcesPath: null
}

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })))
  roots.length = 0
})

describe('claude agent teams shim env', () => {
  it('writes a private tmux shim that calls the Orca Lab shim command', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orca-agent-teams-shim-'))
    roots.push(root)

    await ensureClaudeAgentTeamsShimDir(root)

    await expect(readFile(join(root, 'tmux'), 'utf8')).resolves.toContain('agent-teams-tmux "$@"')
  })

  it('builds native shim env only for direct Claude commands', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orca-agent-teams-cli-'))
    roots.push(root)
    const cliName = process.platform === 'win32' ? 'orca-dev.cmd' : 'orca-dev'
    const cliPath = join(root, cliName)
    await writeFile(cliPath, '#!/usr/bin/env sh\n', 'utf8')
    if (process.platform !== 'win32') {
      await chmod(cliPath, 0o755)
    }

    let capturedShimBin = ''
    const plan = await buildClaudeAgentTeamsLaunchPlan({
      command: "claude 'hello'",
      mode: 'native-panes-shim',
      baseEnv: { PATH: root },
      running: packaged,
      createTeamEnv: (shimDir, shimBin) => {
        capturedShimBin = shimBin
        return {
          PATH: `${shimDir}:/usr/bin`,
          TMUX: '/tmp/orca/fake,0,0',
          TMUX_PANE: '%1'
        }
      }
    })

    if (process.platform === 'win32') {
      expect(plan).toMatchObject({
        command: "claude --teammate-mode in-process 'hello'",
        env: { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' }
      })
      expect(plan?.envToDelete).toBeUndefined()
      expect(capturedShimBin).toBe('')
    } else {
      expect(plan).toMatchObject({
        command: "claude --teammate-mode auto 'hello'",
        env: expect.objectContaining({ TMUX_PANE: '%1' }),
        envToDelete: ['TERM_PROGRAM', 'ORCA_ATTRIBUTION_SHIM_DIR']
      })
      expect(capturedShimBin).toBe(cliPath)
    }

    await expect(
      buildClaudeAgentTeamsLaunchPlan({
        command: "echo ok; claude 'hello'",
        mode: 'native-panes-shim',
        baseEnv: {},
        running: packaged,
        createTeamEnv: () => ({})
      })
    ).resolves.toBeNull()
  })

  it('quotes the orchestrator game for the shell of the pane it launches in', async () => {
    const game = async () => ({
      args: ['--plugin-dir', 'C:\\Program Files\\Orca\\orca-game'],
      env: { ORCA_GAME_MODE: 'on' }
    })
    const launch = (gameShell: 'cmd' | 'powershell') =>
      buildClaudeAgentTeamsLaunchPlan({
        command: 'claude',
        mode: 'in-process',
        baseEnv: {},
        running: packaged,
        createTeamEnv: () => ({}),
        game,
        gameShell
      })

    expect((await launch('cmd'))?.command).toBe(
      'claude "--plugin-dir" "C:\\Program Files\\Orca\\orca-game" --teammate-mode in-process'
    )
    expect((await launch('powershell'))?.command).toBe(
      "claude '--plugin-dir' 'C:\\Program Files\\Orca\\orca-game' --teammate-mode in-process"
    )
    expect((await launch('powershell'))?.env).toMatchObject({ ORCA_GAME_MODE: 'on' })
  })

  it('reopens a game lead with one --teammate-mode in its command and its kept launch (ORCA-1249)', async () => {
    const resume = buildAgentResumeStartupPlan({
      agent: 'claude',
      providerSession: { key: 'session_id', id: 'lead-session' },
      cmdOverrides: {},
      platform: 'darwin',
      agentArgs: leadResumeArgsOf({
        agentCommand: "claude '--plugin-dir' '/orca-game' --teammate-mode auto",
        agentArgs: ''
      })
    })
    const plan = await buildClaudeAgentTeamsLaunchPlan({
      command: resume?.launchCommand,
      mode: 'in-process',
      baseEnv: {},
      running: packaged,
      createTeamEnv: () => ({}),
      game: async () => ({ args: ['--plugin-dir', '/orca-game'], env: {} })
    })
    const kept = addClaudeTeammateModeAuto(resume?.launchConfig.agentCommand ?? '')

    expect(plan?.command).toBe(
      "claude '--plugin-dir' '/orca-game' '--teammate-mode' 'auto' '--resume' 'lead-session'"
    )
    expect(kept).toBe("claude '--teammate-mode' 'auto'")
  })

  // Why skipped on Windows: a native-panes team launches in-process there, so the command differs.
  it.skipIf(process.platform === 'win32')(
    'adds the orchestrator game to a team launch and resolves it only for one',
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'orca-agent-teams-cli-'))
      roots.push(root)
      const cliPath = join(root, 'orca-dev')
      await writeFile(cliPath, '#!/usr/bin/env sh\n', 'utf8')
      await chmod(cliPath, 0o755)
      let gameCalls = 0
      const game = async () => {
        gameCalls += 1
        return { args: ['--plugin-dir', '/r/orca-game'], env: { ORCA_GAME_MODE: 'on' } }
      }

      const native = await buildClaudeAgentTeamsLaunchPlan({
        command: 'claude',
        mode: 'native-panes-shim',
        baseEnv: { PATH: root },
        running: packaged,
        createTeamEnv: () => ({ TMUX_PANE: '%1' }),
        game
      })
      const inProcess = await buildClaudeAgentTeamsLaunchPlan({
        command: 'claude',
        mode: 'in-process',
        baseEnv: {},
        running: packaged,
        createTeamEnv: () => ({}),
        game
      })
      const plain = await buildClaudeAgentTeamsLaunchPlan({
        command: 'echo ok',
        mode: 'native-panes-shim',
        baseEnv: { PATH: root },
        running: packaged,
        createTeamEnv: () => ({}),
        game
      })

      expect(native?.command).toBe("claude '--plugin-dir' '/r/orca-game' --teammate-mode auto")
      expect(native?.env).toMatchObject({ TMUX_PANE: '%1', ORCA_GAME_MODE: 'on' })
      expect(native?.game?.args).toEqual(['--plugin-dir', '/r/orca-game'])
      expect(inProcess?.command).toBe(
        "claude '--plugin-dir' '/r/orca-game' --teammate-mode in-process"
      )
      expect(inProcess?.env).toMatchObject({ ORCA_GAME_MODE: 'on' })
      expect(plain).toBeNull()
      expect(gameCalls).toBe(2)
    }
  )

  it('resolves the dev CLI wrapper for the tmux callback binary', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orca-agent-teams-cli-'))
    roots.push(root)
    const cliName = process.platform === 'win32' ? 'orca-dev.cmd' : 'orca-dev'
    const cliPath = join(root, cliName)
    await writeFile(cliPath, '#!/usr/bin/env sh\n', 'utf8')
    if (process.platform !== 'win32') {
      await chmod(cliPath, 0o755)
    }

    expect(resolveClaudeAgentTeamsShimBin({ PATH: root }, packaged)).toBe(cliPath)
  })

  async function installedAndDanglingOrcaOnPath(): Promise<string> {
    const pathDir = await mkdtemp(join(tmpdir(), 'orca-agent-teams-path-'))
    roots.push(pathDir)
    for (const name of ['orca', 'orca-ide', 'orca.cmd', 'orca-dev.cmd']) {
      await writeFile(join(pathDir, name), '#!/usr/bin/env sh\n', 'utf8')
      await chmod(join(pathDir, name), 0o755)
    }
    // The reported /usr/local/bin/orca-dev: a link into a deleted worktree (Windows needs rights for a link).
    if (process.platform !== 'win32') {
      await symlink(join(pathDir, 'deleted-worktree', 'orca-dev.mjs'), join(pathDir, 'orca-dev'))
    }
    return pathDir
  }

  it("resolves a dev build's own launcher ahead of the installed CLI on PATH", async () => {
    const pathDir = await installedAndDanglingOrcaOnPath()
    const userDataPath = await mkdtemp(join(tmpdir(), 'orca-dev-user-data-'))
    roots.push(userDataPath)
    const own = join(
      userDataPath,
      'cli',
      'bin',
      process.platform === 'win32' ? 'orca-dev.cmd' : 'orca-dev'
    )
    await mkdir(dirname(own), { recursive: true })
    await writeFile(own, '#!/usr/bin/env sh\n', 'utf8')
    await chmod(own, 0o755)

    expect(
      resolveClaudeAgentTeamsShimBin(
        { PATH: pathDir },
        { isPackaged: false, userDataPath, resourcesPath: null }
      )
    ).toBe(own)
  })

  it('never hands a dev build the installed CLI when its own launcher is missing', async () => {
    const pathDir = await installedAndDanglingOrcaOnPath()
    const userDataPath = await mkdtemp(join(tmpdir(), 'orca-dev-user-data-'))
    roots.push(userDataPath)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(
      resolveClaudeAgentTeamsShimBin(
        { PATH: pathDir },
        { isPackaged: false, userDataPath, resourcesPath: null }
      )
    ).toBeNull()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(join(userDataPath, 'cli', 'bin')))
    warn.mockRestore()
  })

  it('refuses to resolve a CLI through relative PATH entries or a bare override', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orca-agent-teams-cli-'))
    roots.push(root)
    for (const name of ['orca', 'orca-ide', 'orca.cmd']) {
      const path = join(root, name)
      await writeFile(path, '#!/usr/bin/env sh\n', 'utf8')
      if (process.platform !== 'win32') {
        await chmod(path, 0o755)
      }
    }

    expect(resolveClaudeAgentTeamsShimBin({ PATH: '.' }, packaged)).toBeNull()
    expect(resolveClaudeAgentTeamsShimBin({ PATH: '' }, packaged)).toBeNull()
    expect(
      resolveClaudeAgentTeamsShimBin({ PATH: '.', ORCA_AGENT_TEAMS_SHIM_BIN: 'orca' }, packaged)
    ).toBeNull()
    // Why: a bare override is still honored when it maps to a real absolute PATH entry.
    expect(
      resolveClaudeAgentTeamsShimBin({ PATH: root, ORCA_AGENT_TEAMS_SHIM_BIN: 'orca' }, packaged)
    ).toBe(join(root, 'orca'))
  })

  it.skipIf(process.platform !== 'win32')(
    'resolves through the Windows `Path` env spelling',
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'orca-agent-teams-cli-'))
      roots.push(root)
      const cliPath = join(root, 'orca.cmd')
      await writeFile(cliPath, '@echo off\r\n', 'utf8')

      expect(resolveClaudeAgentTeamsShimBin({ Path: root }, packaged)).toBe(cliPath)
    }
  )

  it('falls back to in-process teammates when no absolute CLI can be qualified', async () => {
    const createTeamEnv = (): Record<string, string> => {
      throw new Error('native shim env must not be built without a qualified CLI')
    }

    await expect(
      buildClaudeAgentTeamsLaunchPlan({
        command: 'claude',
        mode: 'native-panes-shim',
        baseEnv: { PATH: '.' },
        running: packaged,
        createTeamEnv
      })
    ).resolves.toEqual({
      command: 'claude --teammate-mode in-process',
      env: { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' }
    })
  })

  it.skipIf(process.platform === 'win32')(
    'never runs a cwd-resolved orca when the shim bin is unqualified',
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'orca-agent-teams-shim-'))
      roots.push(root)
      await ensureClaudeAgentTeamsShimDir(root)
      const cwd = await mkdtemp(join(tmpdir(), 'orca-agent-teams-cwd-'))
      roots.push(cwd)
      const marker = join(cwd, 'hijacked')
      for (const name of ['orca', 'orca-ide']) {
        const decoy = join(cwd, name)
        await writeFile(decoy, `#!/usr/bin/env sh\ntouch ${JSON.stringify(marker)}\n`, 'utf8')
        await chmod(decoy, 0o755)
      }

      const hijack = spawnSync(join(root, 'tmux'), ['display-message', '-p', '#{pane_id}'], {
        cwd,
        env: { PATH: `.:${process.env.PATH ?? ''}` },
        encoding: 'utf8'
      })

      expect(hijack.status).toBe(127)
      expect(hijack.stderr).toContain('absolute path')
      expect(existsSync(marker)).toBe(false)

      const cli = join(cwd, 'fake-orca')
      await writeFile(cli, '#!/usr/bin/env sh\necho "ran $*"\n', 'utf8')
      await chmod(cli, 0o755)
      const qualified = spawnSync(join(root, 'tmux'), ['list-panes'], {
        cwd,
        env: { PATH: `.:${process.env.PATH ?? ''}`, ORCA_AGENT_TEAMS_SHIM_BIN: cli },
        encoding: 'utf8'
      })

      expect(qualified.status).toBe(0)
      expect(qualified.stdout.trim()).toBe('ran agent-teams-tmux list-panes')
    }
  )

  it('writes a Windows shim that rejects an unqualified shim bin', () => {
    const script = windowsClaudeAgentTeamsShimScript()

    expect(script).not.toMatch(/^set "ORCA_AGENT_TEAMS_SHIM_BIN=orca/m)
    expect(script).toContain('if "%ORCA_SHIM_BIN:~1,1%"==":" goto :run')
    // Why: `call` would re-expand `%2`-style tmux pane args as batch parameters.
    expect(script).toContain('\r\n"%ORCA_SHIM_BIN%" agent-teams-tmux %*\r\n')
    expect(script).toContain('exit /b 127')
  })
})

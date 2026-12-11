import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  areSameHomePath,
  assertElectronResolvedIsolatedHome,
  createElectronHomeIsolation
} from './electron-home-isolation'

const tempDirs: string[] = []

afterEach(() => {
  for (const tempDir of tempDirs.splice(0)) {
    rmSync(tempDir, { recursive: true, force: true })
  }
})

function createUserDataDir(): string {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'orca-home-isolation-test-'))
  tempDirs.push(tempDir)
  return tempDir
}

describe('createElectronHomeIsolation', () => {
  it('strips ambient home and Codex state before forcing a disposable home', () => {
    const userDataDir = createUserDataDir()
    const isolation = createElectronHomeIsolation({
      inheritedEnv: {
        HOME: '/real/home',
        USERPROFILE: '/real/home',
        CODEX_HOME: '/real/codex',
        ORCA_CODEX_HOME: '/real/orca-codex',
        ZDOTDIR: '/real/zdotdir',
        PATH: '/bin'
      },
      launchEnv: { TEST_TOKEN: 'safe' },
      extraEnv: { EXTRA_TEST_FLAG: '1' },
      userDataDir,
      realHome: '/real/home'
    })

    // Why: the disposable home must be the canonical spelling (no tmpdir
    // symlink/8.3 alias) or git-canonicalized worktree paths stop matching.
    const canonicalHome = realpathSync.native(path.join(userDataDir, 'home'))
    expect(isolation.isolatedHome).toBe(canonicalHome)
    expect(isolation.env).toMatchObject({
      PATH: '/bin',
      TEST_TOKEN: 'safe',
      EXTRA_TEST_FLAG: '1',
      HOME: canonicalHome,
      USERPROFILE: canonicalHome,
      ORCA_E2E_USER_DATA_DIR: userDataDir
    })
    expect(isolation.env.CODEX_HOME).toBeUndefined()
    expect(isolation.env.ORCA_CODEX_HOME).toBeUndefined()
    expect(isolation.env.ZDOTDIR).toBeUndefined()
    // Codex always routes to the resolved home, so the post-launch guard must
    // accept the boundary this env produces.
    expect(() =>
      assertElectronResolvedIsolatedHome(isolation.isolatedHome, isolation)
    ).not.toThrow()
  })

  it("never hands the app the runner's Claude home, but keeps one a spec sets itself (ORCA-1715)", () => {
    const ambient = createElectronHomeIsolation({
      inheritedEnv: { CLAUDE_CONFIG_DIR: '/real/claude-accounts/a/auth', PATH: '/bin' },
      launchEnv: {},
      extraEnv: {},
      userDataDir: createUserDataDir(),
      realHome: '/real/home'
    })
    expect(ambient.env.CLAUDE_CONFIG_DIR).toBeUndefined()

    const own = createElectronHomeIsolation({
      inheritedEnv: { CLAUDE_CONFIG_DIR: '/real/claude-accounts/a/auth' },
      launchEnv: {},
      extraEnv: { CLAUDE_CONFIG_DIR: '/tmp/e2e-claude' },
      userDataDir: createUserDataDir(),
      realHome: '/real/home'
    })
    expect(own.env.CLAUDE_CONFIG_DIR).toBe('/tmp/e2e-claude')
  })

  it('pins the app locale to English over a host in another language', () => {
    const isolation = createElectronHomeIsolation({
      inheritedEnv: { LANG: 'es_ES.UTF-8', LC_ALL: 'es_ES.UTF-8', LANGUAGE: 'es_CO:es' },
      launchEnv: {},
      extraEnv: {},
      userDataDir: createUserDataDir(),
      realHome: '/real/home'
    })

    expect(isolation.env).toMatchObject({
      LANG: 'en_US.UTF-8',
      LC_ALL: 'en_US.UTF-8',
      LANGUAGE: 'en_US:en'
    })
  })

  it('lets a spec ask for another locale on purpose', () => {
    const isolation = createElectronHomeIsolation({
      inheritedEnv: { LANG: 'de_DE.UTF-8' },
      launchEnv: { LANG: 'es_ES.UTF-8' },
      extraEnv: { LC_ALL: 'es_ES.UTF-8' },
      userDataDir: createUserDataDir(),
      realHome: '/real/home'
    })

    expect(isolation.env).toMatchObject({ LANG: 'es_ES.UTF-8', LC_ALL: 'es_ES.UTF-8' })
  })

  it('rejects generic fixture overlays that could escape the boundary', () => {
    expect(() =>
      createElectronHomeIsolation({
        inheritedEnv: {},
        launchEnv: { CODEX_HOME: '/unsafe' },
        extraEnv: {},
        userDataDir: createUserDataDir(),
        realHome: '/real/home'
      })
    ).toThrow(/launchEnv\.CODEX_HOME/)

    expect(() =>
      createElectronHomeIsolation({
        inheritedEnv: {},
        launchEnv: {},
        extraEnv: { ORCA_E2E_USER_DATA_DIR: '/unsafe' },
        userDataDir: createUserDataDir(),
        realHome: '/real/home'
      })
    ).toThrow(/orcaAppExtraEnv\.ORCA_E2E_USER_DATA_DIR/)
  })

  it('compares Windows home paths case-insensitively', () => {
    expect(areSameHomePath('C:\\Users\\Alice', 'c:\\users\\alice', 'win32')).toBe(true)
  })
})

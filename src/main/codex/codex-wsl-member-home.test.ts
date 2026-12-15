import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  symlinkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { HookDefinition } from '../agent-hooks/installer-utils'
import { computeTrustKey, readHookTrustEntries, upsertHookTrustEntries } from './config-toml-trust'
import { createCodexHookTrustEntry } from './codex-hook-identity'
import { ORCA_MEMBER_LAUNCH_ENV } from './codex-member-launch-hooks'
import type { CodexWslRuntimeHookInstallPlan } from './codex-wsl-hook-install-plan'
import {
  _internals as memberHomeInternals,
  getWslMemberHomePlan,
  prepareCodexWslMemberLaunchHome,
  type LinkWslMemberHome
} from './codex-wsl-member-home'
import { _internals } from './hook-service'
import { isCodexManagedCommand } from './hook-service-test-harness'

type HooksFile = { hooks: Record<string, HookDefinition[]> }

const MEMBER_ENV = { [ORCA_MEMBER_LAUNCH_ENV]: '1' }

let tempRoots: string[] = []
let previousUserDataPath: string | undefined

beforeEach(() => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'orca-wsl-member-userdata-'))
  tempRoots.push(userDataDir)
  previousUserDataPath = process.env.ORCA_USER_DATA_PATH
  process.env.ORCA_USER_DATA_PATH = userDataDir
})

afterEach(() => {
  for (const root of tempRoots) {
    rmSync(root, { recursive: true, force: true })
  }
  tempRoots = []
  if (previousUserDataPath === undefined) {
    delete process.env.ORCA_USER_DATA_PATH
  } else {
    process.env.ORCA_USER_DATA_PATH = previousUserDataPath
  }
})

// Why: the shared home doubles as the guest path so the real link script runs against it here.
function createSharedHome(): CodexWslRuntimeHookInstallPlan {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'orca-wsl-shared-home-')))
  tempRoots.push(root)
  return {
    configPath: join(root, 'hooks.json'),
    tomlPath: join(root, 'config.toml'),
    scriptPath: join(root, '.orca', 'agent-hooks', 'codex-hook.sh'),
    commandScriptPath: `${root}/.orca/agent-hooks/codex-hook.sh`,
    trustConfigPath: `${root}/hooks.json`,
    wslDistro: 'Ubuntu',
    linuxRuntimeHome: root
  }
}

const linkWithLocalShell: LinkWslMemberHome = ({ sharedHome, memberHome }) =>
  execFileSync(
    '/bin/sh',
    ['-c', memberHomeInternals.LINK_SHARED_HOME_SCRIPT, 'sh', sharedHome, memberHome],
    { encoding: 'utf-8' }
  )

// The person's WSL home as Orca leaves it today: its status hooks plus one hook the person
// reviewed and one they never did.
function seedSharedHome(plan: CodexWslRuntimeHookInstallPlan): void {
  writeFileSync(
    plan.configPath,
    `${JSON.stringify({
      hooks: {
        Stop: [
          { hooks: [{ type: 'command', command: 'reviewed-notify.sh' }] },
          { hooks: [{ type: 'command', command: 'unreviewed-notify.sh' }] }
        ]
      }
    })}\n`,
    'utf-8'
  )
  writeFileSync(plan.tomlPath, 'model = "gpt-5"\n', 'utf-8')
  expect(_internals.installManagedHooksIntoWslRuntime(plan).state).toBe('installed')
  const installed = JSON.parse(readFileSync(plan.configPath, 'utf-8')) as HooksFile
  const reviewedIndex = installed.hooks.Stop!.findIndex(
    (group) => group.hooks?.[0]?.command === 'reviewed-notify.sh'
  )
  upsertHookTrustEntries(plan.tomlPath, [
    {
      ...createCodexHookTrustEntry(
        plan.trustConfigPath,
        'Stop',
        reviewedIndex,
        0,
        installed.hooks.Stop![reviewedIndex]!,
        installed.hooks.Stop![reviewedIndex]!.hooks![0]!
      )!,
      trustedHash: 'sha256:person-reviewed'
    }
  ])
  writeFileSync(join(plan.linuxRuntimeHome, 'auth.json'), '{"tokens":"person"}\n', 'utf-8')
}

/** What Codex's startup review counts: every non-builtin hook without a trusted hash. */
function hooksNeedingReview(plan: CodexWslRuntimeHookInstallPlan): string[] {
  const hooks = (JSON.parse(readFileSync(plan.configPath, 'utf-8')) as HooksFile).hooks
  const trust = readHookTrustEntries(plan.tomlPath)
  const needingReview: string[] = []
  for (const [eventName, groups] of Object.entries(hooks)) {
    groups.forEach((group, groupIndex) => {
      group.hooks?.forEach((hook, handlerIndex) => {
        const entry = createCodexHookTrustEntry(
          plan.trustConfigPath,
          eventName,
          groupIndex,
          handlerIndex,
          group,
          hook
        )
        if (entry && !trust.get(computeTrustKey(entry))?.trustedHash) {
          needingReview.push(hook.command ?? '')
        }
      })
    })
  }
  return needingReview
}

function userCommands(plan: CodexWslRuntimeHookInstallPlan): string[] {
  const hooks = (JSON.parse(readFileSync(plan.configPath, 'utf-8')) as HooksFile).hooks
  return Object.values(hooks)
    .flat()
    .flatMap((group) => group.hooks ?? [])
    .map((hook) => hook.command ?? '')
    .filter((command) => !isCodexManagedCommand(command))
}

describe('WSL Codex member launch home (ORCA-1735)', () => {
  it.skipIf(process.platform === 'win32')(
    'starts a member with only the reviewed hooks and leaves the person their hooks.json',
    () => {
      const shared = createSharedHome()
      seedSharedHome(shared)
      const personHooksBefore = readFileSync(shared.configPath, 'utf-8')
      expect(hooksNeedingReview(shared)).toEqual(['unreviewed-notify.sh'])

      const memberHome = prepareCodexWslMemberLaunchHome({
        sharedPlan: shared,
        launchEnv: MEMBER_ENV,
        hooksEnabled: true,
        link: linkWithLocalShell
      })

      const member = getWslMemberHomePlan(shared)
      expect(memberHome).toBe(join(shared.linuxRuntimeHome, '.orca', 'member-home'))
      expect(hooksNeedingReview(member)).toEqual([])
      expect(userCommands(member)).toEqual(['reviewed-notify.sh'])
      expect(
        (JSON.parse(readFileSync(member.configPath, 'utf-8')) as HooksFile).hooks.Stop?.[0]
          ?.hooks?.[0]?.command
      ).toSatisfy(isCodexManagedCommand)
      expect(readFileSync(member.tomlPath, 'utf-8')).toContain('model = "gpt-5"')
      expect(readFileSync(member.tomlPath, 'utf-8')).toContain('sha256:person-reviewed')

      // The person's own pane keeps its hooks.json, so it still shows the dialog.
      expect(readFileSync(shared.configPath, 'utf-8')).toBe(personHooksBefore)
      expect(hooksNeedingReview(shared)).toEqual(['unreviewed-notify.sh'])

      // A member's token refresh and transcripts land in the person's home.
      expect(lstatSync(join(memberHome!, 'auth.json')).isSymbolicLink()).toBe(true)
      expect(readFileSync(join(memberHome!, 'auth.json'), 'utf-8')).toBe('{"tokens":"person"}\n')
      expect(lstatSync(join(memberHome!, 'sessions')).isSymbolicLink()).toBe(true)
      expect(realpathSync(join(memberHome!, 'sessions'))).toBe(
        join(shared.linuxRuntimeHome, 'sessions')
      )
    }
  )

  it.skipIf(process.platform === 'win32')(
    'keeps the reviewed hooks for a member when Orca status hooks are off',
    () => {
      const shared = createSharedHome()
      seedSharedHome(shared)

      const memberHome = prepareCodexWslMemberLaunchHome({
        sharedPlan: shared,
        launchEnv: MEMBER_ENV,
        hooksEnabled: false,
        link: linkWithLocalShell
      })

      const member = getWslMemberHomePlan(shared)
      expect(memberHome).not.toBeNull()
      expect(userCommands(member)).toEqual(['reviewed-notify.sh'])
      expect(hooksNeedingReview(member)).toEqual([])
    }
  )

  it.skipIf(process.platform === 'win32')(
    'keys member trust by the canonical home Codex sees when the WSL home is reached through a link',
    () => {
      const canonical = createSharedHome()
      seedSharedHome(canonical)
      const alias = `${canonical.linuxRuntimeHome}-alias`
      symlinkSync(canonical.linuxRuntimeHome, alias)
      tempRoots.push(alias)
      const logical: CodexWslRuntimeHookInstallPlan = {
        configPath: join(alias, 'hooks.json'),
        tomlPath: join(alias, 'config.toml'),
        scriptPath: join(alias, '.orca', 'agent-hooks', 'codex-hook.sh'),
        commandScriptPath: `${alias}/.orca/agent-hooks/codex-hook.sh`,
        trustConfigPath: `${alias}/hooks.json`,
        wslDistro: 'Ubuntu',
        linuxRuntimeHome: alias
      }

      expect(
        prepareCodexWslMemberLaunchHome({
          sharedPlan: logical,
          launchEnv: MEMBER_ENV,
          hooksEnabled: true,
          link: linkWithLocalShell
        })
      ).toBe(join(alias, '.orca', 'member-home'))

      const member = getWslMemberHomePlan(canonical)
      expect(userCommands(member)).toEqual(['reviewed-notify.sh'])
      expect(hooksNeedingReview(member)).toEqual([])
    }
  )

  it("leaves a person's pane on the shared home", () => {
    const shared = createSharedHome()
    seedSharedHome(shared)

    expect(
      prepareCodexWslMemberLaunchHome({
        sharedPlan: shared,
        launchEnv: {},
        hooksEnabled: true,
        link: () => {
          throw new Error('a person pane must not build a member home')
        }
      })
    ).toBeNull()
    expect(existsSync(join(shared.linuxRuntimeHome, '.orca', 'member-home'))).toBe(false)
  })

  it('falls back to the shared home when the distro cannot link the member home', () => {
    const shared = createSharedHome()
    seedSharedHome(shared)
    const personHooksBefore = readFileSync(shared.configPath, 'utf-8')

    expect(
      prepareCodexWslMemberLaunchHome({
        sharedPlan: shared,
        launchEnv: MEMBER_ENV,
        hooksEnabled: true,
        link: () => {
          throw new Error('wsl.exe timed out')
        }
      })
    ).toBeNull()
    expect(readFileSync(shared.configPath, 'utf-8')).toBe(personHooksBefore)
  })

  it.skipIf(process.platform === 'win32')(
    'never replaces a real file the member home already holds',
    () => {
      const shared = createSharedHome()
      seedSharedHome(shared)
      const member = getWslMemberHomePlan(shared)
      mkdirSync(member.linuxRuntimeHome, { recursive: true })
      writeFileSync(join(member.linuxRuntimeHome, 'history.jsonl'), 'member\n', 'utf-8')
      writeFileSync(join(shared.linuxRuntimeHome, 'history.jsonl'), 'person\n', 'utf-8')
      writeFileSync(join(shared.linuxRuntimeHome, 'config.toml.bak'), '', 'utf-8')

      linkWithLocalShell({
        distro: 'Ubuntu',
        sharedHome: shared.linuxRuntimeHome,
        memberHome: member.linuxRuntimeHome
      })
      linkWithLocalShell({
        distro: 'Ubuntu',
        sharedHome: shared.linuxRuntimeHome,
        memberHome: member.linuxRuntimeHome
      })

      expect(readFileSync(join(member.linuxRuntimeHome, 'history.jsonl'), 'utf-8')).toBe('member\n')
      expect(existsSync(join(member.linuxRuntimeHome, 'hooks.json'))).toBe(false)
      expect(existsSync(join(member.linuxRuntimeHome, 'config.toml.bak'))).toBe(false)
      expect(existsSync(join(member.linuxRuntimeHome, '.orca', 'member-home'))).toBe(false)
    }
  )
})

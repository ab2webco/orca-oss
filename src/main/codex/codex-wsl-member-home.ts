import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { writeConfigAtomically } from './config-toml-trust'
import type { CodexWslRuntimeHookInstallPlan } from './codex-wsl-hook-install-plan'
import { isOrcaMemberLaunch } from './codex-member-launch-hooks'
import { installWslMemberHooks } from './hook-service'

// Why inside the shared home: the member home's links stay relative, so Linux and the Windows
// \\wsl.localhost reader both resolve them, wherever the person's WSL home is mounted.
const MEMBER_HOME_SEGMENTS = ['.orca', 'member-home'] as const
const LINK_TIMEOUT_MS = 10_000

// Why: auth.json and sessions stay links into the shared home, so a member's token refresh and
// transcripts are the person's; only hooks.json and config.toml (hook trust) are the member's own.
const LINK_SHARED_HOME_SCRIPT = [
  'set -e',
  'shared=$1',
  'member=$2',
  'mkdir -p "$member" "$shared/sessions"',
  'for entry in "$shared"/* "$shared"/.[!.]* "$shared"/..?*; do',
  '  [ -e "$entry" ] || [ -L "$entry" ] || continue',
  '  name=${entry##*/}',
  // Why: Orca writes config.toml.bak and temp siblings beside each file and refuses a linked one.
  '  case $name in hooks.json|hooks.json.*|config.toml|config.toml.*|.orca) continue ;; esac',
  '  if [ -e "$member/$name" ] && [ ! -L "$member/$name" ]; then continue; fi',
  '  ln -sfn "../../$name" "$member/$name"',
  'done',
  '[ -e "$member/auth.json" ] || [ -L "$member/auth.json" ] || ln -s ../../auth.json "$member/auth.json"',
  // Why: Codex canonicalizes CODEX_HOME, so hook trust keys need these paths, not the logical ones.
  'readlink -f -- "$shared"',
  'readlink -f -- "$member"'
].join('\n')

/** Links the member home inside the distro and returns its stdout: the two canonical homes. */
export type LinkWslMemberHome = (args: {
  distro: string
  sharedHome: string
  memberHome: string
}) => string

// Why in the distro: a host-side symlink on \\wsl.localhost stores a UNC target Linux cannot follow.
function linkWslMemberHomeInDistro(args: {
  distro: string
  sharedHome: string
  memberHome: string
}): string {
  return execFileSync(
    'wsl.exe',
    [
      '-d',
      args.distro,
      '--',
      'sh',
      '-c',
      LINK_SHARED_HOME_SCRIPT,
      'sh',
      args.sharedHome,
      args.memberHome
    ],
    {
      encoding: 'utf-8',
      timeout: LINK_TIMEOUT_MS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    }
  )
}

function withLinuxHome(
  plan: CodexWslRuntimeHookInstallPlan,
  linuxHome: string | undefined
): CodexWslRuntimeHookInstallPlan {
  if (!linuxHome?.startsWith('/') || linuxHome === plan.linuxRuntimeHome) {
    return plan
  }
  return {
    ...plan,
    commandScriptPath: `${linuxHome}/.orca/agent-hooks/codex-hook.sh`,
    trustConfigPath: `${linuxHome}/hooks.json`,
    linuxRuntimeHome: linuxHome
  }
}

export function getWslMemberHomePlan(
  sharedPlan: CodexWslRuntimeHookInstallPlan
): CodexWslRuntimeHookInstallPlan {
  const home = join(dirname(sharedPlan.tomlPath), ...MEMBER_HOME_SEGMENTS)
  const linuxHome = [sharedPlan.linuxRuntimeHome, ...MEMBER_HOME_SEGMENTS].join('/')
  return {
    configPath: join(home, 'hooks.json'),
    tomlPath: join(home, 'config.toml'),
    scriptPath: join(home, '.orca', 'agent-hooks', 'codex-hook.sh'),
    commandScriptPath: `${linuxHome}/.orca/agent-hooks/codex-hook.sh`,
    trustConfigPath: `${linuxHome}/hooks.json`,
    wslDistro: sharedPlan.wslDistro,
    linuxRuntimeHome: linuxHome
  }
}

/**
 * A Codex member Orca launches on WSL gets its own CODEX_HOME holding only the hooks the person
 * reviewed, so it never starts on "Hooks need review"; the shared home's hooks.json, which is the
 * person's own, is never filtered (ORCA-1735). Returns null for a person's pane or on any failure,
 * and the launch then keeps the shared home.
 */
export function prepareCodexWslMemberLaunchHome(args: {
  sharedPlan: CodexWslRuntimeHookInstallPlan
  launchEnv: Record<string, string | undefined> | undefined
  hooksEnabled: boolean
  link?: LinkWslMemberHome
}): string | null {
  if (!isOrcaMemberLaunch(args.launchEnv)) {
    return null
  }
  const logicalMemberPlan = getWslMemberHomePlan(args.sharedPlan)
  try {
    const [canonicalShared, canonicalMember] = (args.link ?? linkWslMemberHomeInDistro)({
      distro: args.sharedPlan.wslDistro,
      sharedHome: args.sharedPlan.linuxRuntimeHome,
      memberHome: logicalMemberPlan.linuxRuntimeHome
    })
      .trim()
      .split('\n')
      .map((line) => line.trim())
    const sharedPlan = withLinuxHome(args.sharedPlan, canonicalShared)
    const memberPlan = withLinuxHome(logicalMemberPlan, canonicalMember)
    // Why: a fresh copy each launch keeps the person's settings and project trust current.
    const sharedConfig = existsSync(sharedPlan.tomlPath)
      ? readFileSync(sharedPlan.tomlPath, 'utf-8')
      : ''
    writeConfigAtomically(memberPlan.tomlPath, sharedConfig)
    const status = installWslMemberHooks(sharedPlan, memberPlan, args.hooksEnabled)
    if (status.state === 'error') {
      console.warn('[codex-wsl-member-home] member hooks not prepared', status.detail)
      return null
    }
    return dirname(memberPlan.tomlPath)
  } catch (error) {
    console.warn('[codex-wsl-member-home] member home not prepared', error)
    return null
  }
}

export const _internals = { LINK_SHARED_HOME_SCRIPT }

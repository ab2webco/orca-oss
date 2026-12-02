import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { accountProviderOfAgent } from '../../../../shared/orchestrator-game-member-agent'
import {
  getLiveInjectedClaudePtyAccountId,
  isLiveSharedClaudePty
} from '../../../claude-accounts/live-pty-account-ownership'
import { findDeadHookScripts, type DeadHookScript } from '../../../claude/dead-hook-scripts'
import type { OrcaRuntimeService } from '../../orca-runtime'

const HOOK_SCRIPT_MISSING_ACTION = 'hook_script_missing'

type MemberDeadHookRuntime = Pick<
  OrcaRuntimeService,
  'snapshotClaudeTerminalSwitchTarget' | 'getClaudeManagedAuthPath'
>

type MemberDeadHookEffect = {
  kind: 'agent_config'
  action: typeof HOOK_SCRIPT_MISSING_ACTION
  id: string
  warning: string
}

/** The Claude config folder the pane's CLI was launched with; null when Orca cannot tell or read it. */
function paneClaudeConfigDirOf(runtime: MemberDeadHookRuntime, ptyId: string): string | null {
  const injected = getLiveInjectedClaudePtyAccountId(ptyId)
  if (injected) {
    return runtime.getClaudeManagedAuthPath(injected)
  }
  return isLiveSharedClaudePty(ptyId)
    ? process.env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude')
    : null
}

async function readSettings(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
}

function memberDeadHookWarningOf(dead: DeadHookScript): string {
  return `Claude ${dead.event} hook script ${dead.scriptPath} is missing, so the hook fails on every matching call and its check never runs. It is named in ${dead.settingsPath}: remove it there or restore the script.`
}

/**
 * Reports once, at a game member's start, each hook in the settings its Claude loads whose script
 * is gone (ORCA-1543); Claude itself repeats the failure on every matching call. Never fails the start.
 */
export async function reportMemberDeadHooks(args: {
  runtime: MemberDeadHookRuntime
  params: { game?: boolean }
  agent: string | undefined
  terminalHandle: string
  effects: { push(effect: MemberDeadHookEffect): unknown }
}): Promise<void> {
  if (!args.params.game || accountProviderOfAgent(args.agent) !== 'claude') {
    return
  }
  try {
    const pane = await args.runtime.snapshotClaudeTerminalSwitchTarget({
      kind: 'handle',
      terminal: args.terminalHandle
    })
    // Why: an SSH or WSL pane loads settings this host cannot read.
    if (!pane.ok || !pane.cwd || pane.remoteConnectionId || pane.isWsl) {
      return
    }
    const configDir = paneClaudeConfigDirOf(args.runtime, pane.ptyId)
    const settingsPaths = [
      ...(configDir ? [join(configDir, 'settings.json')] : []),
      join(pane.cwd, '.claude', 'settings.json'),
      join(pane.cwd, '.claude', 'settings.local.json')
    ]
    for (const settingsPath of settingsPaths) {
      const settings = await readSettings(settingsPath)
      for (const dead of findDeadHookScripts(settingsPath, settings, existsSync, {
        projectDir: pane.cwd
      })) {
        args.effects.push({
          kind: 'agent_config',
          action: HOOK_SCRIPT_MISSING_ACTION,
          id: args.terminalHandle,
          warning: memberDeadHookWarningOf(dead)
        })
      }
    }
  } catch (error) {
    console.warn('[orchestration] member hook script check failed', error)
  }
}

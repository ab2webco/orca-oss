import { useEffect, useMemo } from 'react'
import { useAppStore } from '@/store'
import { getAgentLabel } from '@/lib/agent-catalog'
import { useDetectedAgents } from '@/hooks/useDetectedAgents'
import { useAgentDetectionTargetForWorktree } from '@/hooks/useAgentDetectionTarget'
import type { TuiAgent } from '../../../../shared/tui-agent'
import type { OnboardingCheck } from './onboarding-checks'
import type { OnboardingWorkMode } from './onboarding-steps'

/** What this project's machine has before anything starts: git, and an agent CLI to run. */
export type OnboardingReadiness = {
  git: OnboardingCheck
  agents: OnboardingCheck
  /** The lead runs on Claude Code, so a team needs it whatever the members run. */
  claude: OnboardingCheck
  /** The agent One agent opens: the default when it is installed, else the first one found. */
  agent: TuiAgent | null
  retry: () => void
}

export function gitCheckOf(args: {
  checked: boolean
  git: { installed: boolean } | null | undefined
}): OnboardingCheck {
  if (!args.checked) {
    return { kind: 'checking' }
  }
  if (!args.git) {
    return { kind: 'unknown' }
  }
  return args.git.installed ? { kind: 'ok', detail: null } : { kind: 'fail', reason: 'no-git' }
}

// Why left out: the team launcher runs Claude Code as a lead; it is not a CLI of its own.
const standalone = (detected: readonly TuiAgent[]): TuiAgent[] =>
  detected.filter((agent) => agent !== 'claude-agent-teams')

/** No list yet: still reading, or (`failed`) an SSH or paired host that did not answer, which never waits forever. */
const unreadAgentsCheck = (failed: boolean): OnboardingCheck =>
  failed ? { kind: 'unknown' } : { kind: 'checking' }

export function agentsCheckOf(
  detected: readonly TuiAgent[] | null,
  failed = false
): OnboardingCheck {
  if (detected === null) {
    return unreadAgentsCheck(failed)
  }
  const agents = standalone(detected)
  return agents.length > 0
    ? { kind: 'ok', detail: agents.map(getAgentLabel).join(', ') }
    : { kind: 'fail', reason: 'no-agent' }
}

export function claudeCheckOf(
  detected: readonly TuiAgent[] | null,
  failed = false
): OnboardingCheck {
  if (detected === null) {
    return unreadAgentsCheck(failed)
  }
  return detected.includes('claude')
    ? { kind: 'ok', detail: null }
    : { kind: 'fail', reason: 'no-claude' }
}

/**
 * The choice step's check: a choice, and what that choice needs. One agent needs an agent CLI; a
 * team needs git for its members' workspaces and Claude Code for its lead. A read that could not
 * be made passes, as the account step's does, since starting proves it.
 */
export function modeCheckOf(
  mode: OnboardingWorkMode | null,
  readiness: Pick<OnboardingReadiness, 'git' | 'agents' | 'claude'>
): OnboardingCheck {
  if (mode === null) {
    return { kind: 'todo' }
  }
  const needs = mode === 'agent' ? [readiness.agents] : [readiness.git, readiness.claude]
  const failed = needs.find((check) => check.kind === 'fail')
  if (failed) {
    return failed
  }
  if (needs.some((check) => check.kind === 'checking')) {
    return { kind: 'checking' }
  }
  return { kind: 'ok', detail: null }
}

export function onboardingAgentOf(
  detected: readonly TuiAgent[] | null,
  preferred: TuiAgent | null | undefined
): TuiAgent | null {
  const agents = detected ? standalone(detected) : []
  if (agents.length === 0) {
    return null
  }
  return preferred && agents.includes(preferred) ? preferred : agents[0]!
}

/** The open project's machine, read live: its preflight for git and its detected agents. */
export function useOnboardingReadiness(): OnboardingReadiness {
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const detection = useDetectedAgents(useAgentDetectionTargetForWorktree(worktreeId))
  const { detectedIds, detectionFailed } = detection
  const refreshAgents = detection.refresh
  const checked = useAppStore((s) => s.preflightStatusChecked)
  const git = useAppStore((s) => s.preflightStatus?.git)
  const refresh = useAppStore((s) => s.refreshPreflightStatus)
  const preferred = useAppStore((s) => s.settings?.defaultTuiAgent)
  useEffect(() => {
    if (!checked) {
      void refresh()
    }
  }, [checked, refresh])
  return useMemo(
    () => ({
      git: gitCheckOf({ checked, git }),
      agents: agentsCheckOf(detectedIds, detectionFailed),
      claude: claudeCheckOf(detectedIds, detectionFailed),
      agent: onboardingAgentOf(detectedIds, preferred === 'blank' ? null : preferred),
      retry: () => {
        void refresh({ force: true })
        // Why caught: a host that still does not answer shows through detectionFailed.
        refreshAgents().catch(() => undefined)
      }
    }),
    [checked, git, detectedIds, detectionFailed, preferred, refresh, refreshAgents]
  )
}

import type { RuntimeTerminalAgentStatusState } from '../../../shared/runtime-types'

type HookObservation = { status: NonNullable<RuntimeTerminalAgentStatusState>; updatedAt: number }

/** What the host already knows about a worker terminal, read without asking the agent. */
export type DispatchActivityObservation = {
  /** The freshest agent hook state for the terminal, if its agent reports hooks. */
  hook: HookObservation | null
  /** The latest hook whatever its age; absent from a probe that reads only fresh hooks (ORCA-1839). */
  lastHook?: HookObservation | null
  /** Null until the PTY prints in this app session. */
  lastOutputAt: number | null
}

export type DispatchActivityProbe = (assigneeHandle: string) => DispatchActivityObservation

// Why: a working hook means a turn is in progress; an idle one dates the turn's end, and TUI repaints after it are not progress.
export function activityAt(observation: DispatchActivityObservation, now: number): number | null {
  if (observation.hook) {
    return observation.hook.status === 'working' ? now : observation.hook.updatedAt
  }
  // Why: a settled hook still dates the turn's end once it is stale; a stale working one may be a long quiet tool run (ORCA-1839).
  if (observation.lastHook && observation.lastHook.status !== 'working') {
    return observation.lastHook.updatedAt
  }
  return observation.lastOutputAt
}

/** The activity comes from a hook that reports the turn over, so it dates the turn's end exactly (ORCA-1839). */
export function isSettledActivity(observation: DispatchActivityObservation): boolean {
  const basis = observation.hook ?? observation.lastHook
  return basis !== null && basis !== undefined && basis.status !== 'working'
}

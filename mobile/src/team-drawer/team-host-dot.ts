import type { TeamMachine } from '../../../src/shared/team-panel-model-types'
import type { StatusColorTone } from '../../../src/shared/status-colors'

/** The desktop's host dot: green online, amber loaded, grey offline; never the members' working tone. */
export function teamHostDotRoleOf(
  machine: TeamMachine,
  warnings: readonly string[]
): StatusColorTone {
  if (machine.reading.kind === 'unreachable') {
    return 'idle'
  }
  return warnings.length > 0 ? 'warning' : 'info'
}

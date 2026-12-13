// One sign for the Orca steward's raise or lower on every surface that shows its move: the scenes'
// bubble first, then the Team rows, the phone, the band and the status line (ORCA-1692).

export type TeamStewardLift = 'raise' | 'lower'

export const TEAM_STEWARD_ARROW: Record<TeamStewardLift, string> = { raise: '↑', lower: '↓' }

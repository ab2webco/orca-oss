import type { GameState } from '../types'

let isLaunchedAsMember = false

/** Orca launches a member with ORCA_GAME_ROLE=member, so its band is right before the first poll. */
export const setLaunchRole = (role: string | null | undefined): void => {
  isLaunchedAsMember = role?.trim().toLowerCase() === 'member'
}

export const isMemberPane = (state: Pick<GameState, 'role'> | null): boolean =>
  isLaunchedAsMember || state?.role === 'member'

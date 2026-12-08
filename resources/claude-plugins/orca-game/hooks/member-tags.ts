import type { GameMemberAccount, GameMemberLimit, GameMemberRemote } from '../types'
import { isEnvironmentId } from './game-config'

// What a member card says about the account its agent runs on.

const isShape = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const memberLimitOf = (value: unknown): GameMemberLimit | undefined => {
  if (!isShape(value)) {
    return undefined
  }
  const resetsAt = value.resetsAt
  if (resetsAt !== null && (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt))) {
    return undefined
  }
  return value.loggedOut === true ? { resetsAt, loggedOut: true } : { resetsAt }
}

const PROVIDERS = ['claude', 'codex'] as const

export const memberAccountOf = (value: unknown): GameMemberAccount | undefined => {
  if (!isShape(value)) {
    return undefined
  }
  const provider = PROVIDERS.find((one) => one === value.provider)
  const { id, email } = value
  return provider && typeof id === 'string' && typeof email === 'string' && email.includes('@')
    ? { provider, id, email }
    : undefined
}

export const memberRemoteOf = (value: unknown): GameMemberRemote | undefined =>
  isShape(value) && typeof value.host === 'string' && value.host !== ''
    ? {
        host: value.host,
        ...(isEnvironmentId(value.environmentId) ? { environmentId: value.environmentId } : {}),
        stateKnown: value.stateKnown !== false,
        ...(value.gone === true ? { gone: true as const } : {}),
        ...(value.asleep === true ? { asleep: true as const } : {})
      }
    : undefined

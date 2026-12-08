import type {
  GameMemberAdvisor,
  GameMemberAdvisorDetail,
  GameMemberAdvisorPick,
  GameMemberLaunch
} from '../types'

// What a member card says about the model and effort Jev has that member on.

const isShape = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null)

const pickOf = (value: Record<string, unknown>): GameMemberAdvisorPick => ({
  model: textOrNull(value.model),
  effort: textOrNull(value.effort)
})

const DETAIL_KEYS = [
  'line',
  'skill',
  'tool',
  'hold',
  'confidence',
  'routedModel',
  'sessionModel'
] as const

// Why: a field of another type is dropped alone, so the rest of the report still shows.
const detailOf = (value: Record<string, unknown>): GameMemberAdvisorDetail => {
  const detail: GameMemberAdvisorDetail = {}
  for (const key of DETAIL_KEYS) {
    const one = value[key]
    if (typeof one === 'string' || one === null) {
      detail[key] = one
    }
  }
  return detail
}

export const memberAdvisorOf = (value: unknown): GameMemberAdvisor | undefined => {
  if (!isShape(value) || (value.model !== null && typeof value.model !== 'string')) {
    return undefined
  }
  const pinned = isShape(value.pinned) ? value.pinned : {}
  return {
    ...pickOf(value),
    ...detailOf(value),
    pinned: { model: pinned.model === true, effort: pinned.effort === true },
    ...(isShape(value.previous) ? { previous: pickOf(value.previous) } : {})
  }
}

export const memberLaunchOf = (value: unknown): GameMemberLaunch | undefined => {
  if (!isShape(value)) {
    return undefined
  }
  const launch = pickOf(value)
  const isText = (one: unknown) => one === undefined || one === null || typeof one === 'string'
  const source = value.source === 'session' || value.source === 'launch' ? value.source : undefined
  return isText(value.model) && isText(value.effort) && (launch.model ?? launch.effort) !== null
    ? { ...launch, ...(source ? { source } : {}) }
    : undefined
}

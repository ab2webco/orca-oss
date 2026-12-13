// Why: the store's agent statuses are upstream's AcceptedAgentStatuses, a ReadonlyMap that is not a Map instance.
export function isReadonlyMapLike(value: unknown): value is ReadonlyMap<unknown, unknown> {
  if (value instanceof Map) {
    return true
  }
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Partial<ReadonlyMap<unknown, unknown>>
  return (
    typeof candidate.size === 'number' &&
    typeof candidate.get === 'function' &&
    typeof candidate.entries === 'function'
  )
}

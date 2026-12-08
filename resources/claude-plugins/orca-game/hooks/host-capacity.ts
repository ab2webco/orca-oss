// Mirrors Orca's src/shared/orchestrator-game-host-capacity.ts, which the mod cannot import.
import type { GameHostCapacity, GameState } from '../types'
import { isShape, str, type Shape } from './game-state-shapes'

const MAX_HOSTS = 16

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

const hostOf = (value: unknown): GameHostCapacity[] => {
  const host = isShape(value) ? str(value.host) : undefined
  const running = isShape(value) ? count(value.running) : undefined
  if (!isShape(value) || host === undefined || running === undefined) {
    return []
  }
  const cap = count(value.cap)
  const head = { host, running, ...(cap ? { cap } : {}) }
  if (value.status === 'unreachable') {
    return [{ ...head, status: 'unreachable' }]
  }
  const [cpuCoreCount, totalMemory, availableMemory] = [
    value.cpuCoreCount,
    value.totalMemory,
    value.availableMemory
  ].map(count)
  if (value.status !== 'ok' || !cpuCoreCount || !totalMemory || availableMemory === undefined) {
    return []
  }
  const loadAverage1m = count(value.loadAverage1m) ?? null
  return [{ ...head, status: 'ok', cpuCoreCount, totalMemory, availableMemory, loadAverage1m }]
}

/** Each host Orca publishes for a lead with a paired host (ORCA-841); absent otherwise. */
export const hostCapacityOf = (body: Shape): Pick<GameState, 'hostCapacity'> =>
  Array.isArray(body.hostCapacity)
    ? { hostCapacity: body.hostCapacity.slice(0, MAX_HOSTS).flatMap(hostOf) }
    : {}

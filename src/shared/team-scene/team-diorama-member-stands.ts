import type { DioramaAction, DioramaPlotView } from './team-diorama-actions'
import type { DioramaLayout, DioramaPoint } from './team-diorama-layout'
import { dioramaStandClear } from './team-diorama-roads'

/** Where a member stands off its plot's middle for each state it plays; idle otherwise. */
export const DIORAMA_STAND_OFFSET: Partial<Record<DioramaAction, { dx: number; dz: number }>> = {
  start: { dx: 1.55, dz: 1.2 },
  build: { dx: 1.55, dz: 1.2 },
  inspect: { dx: 0.7, dz: 1.75 },
  wait: { dx: -0.4, dz: 1.6 },
  signal: { dx: 1.6, dz: 1.25 },
  repair: { dx: -1.45, dz: 1.15 },
  cheer: { dx: -0.6, dz: 1.6 }
}
export const DIORAMA_IDLE_STAND_OFFSET = { dx: 0, dz: 1.75 }

/**
 * Where each member stands as its state draws it, the spots the drawn lead talks from. Why
 * shared: the lead's cue times its kept trip with the same spots, or the two disagree and the
 * lead jumps at a new ask (review F1).
 */
export function dioramaMemberStandsOf(
  layout: DioramaLayout,
  views: ReadonlyMap<string, DioramaPlotView>
): Map<string, DioramaPoint> {
  const stands = new Map<string, DioramaPoint>()
  for (const plot of layout.islands.flatMap((i) => i.plots)) {
    const view = plot.key ? views.get(plot.key) : undefined
    if (!plot.key || !view) {
      continue
    }
    const o = DIORAMA_STAND_OFFSET[view.action] ?? DIORAMA_IDLE_STAND_OFFSET
    stands.set(
      plot.key,
      dioramaStandClear(layout, [plot.x + o.dx, plot.z + o.dz], [plot.x, plot.z])
    )
  }
  return stands
}

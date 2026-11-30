// Why: diagnostic for the m1 run of #1539 (ORCA-1386), read only by the steward spec's failure
// message; this file comes out before the PR is queued.
const log = {
  reads: [] as string[],
  noVisit: 0,
  noPlace: 0,
  walking: 0,
  told: 0,
  offFrame: 0,
  lastNdc: 'none',
  saidNonNull: 0,
  floors: 'none'
}

const publish = () => {
  if (typeof document === 'undefined') {
    return
  }
  const { reads, ...rest } = log
  const counts = Object.entries(rest)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ')
  document.documentElement.dataset.scene3dStewardLog = `reads=[${reads.join(' ')}] ${counts}`
}

/** After each read: the visits it left, each start against `now`. */
export function scene3dProbeRead(visits: readonly { key: string; start: number }[], now: number) {
  const v = visits.map((one) => `${one.key}@${(one.start - now).toFixed(1)}`).join(',')
  log.reads = [...log.reads, `[${v}]`].slice(-8)
  publish()
}

/** Each drawn frame's outcome in the actor's tick. */
export function scene3dProbeTick(what: 'noVisit' | 'noPlace' | 'walking' | 'told') {
  log[what] += 1
  publish()
}

/** The first time a visit finds no place: each floor as key:reachable:seat keys. */
export function scene3dProbeFloors(floors: () => string) {
  if (log.floors === 'none') {
    log.floors = floors()
    publish()
  }
}

/** Each says(): null with the head off frame, or a line. */
export function scene3dProbeSays(ndc: { x: number; y: number } | null) {
  if (ndc) {
    log.offFrame += 1
    log.lastNdc = `${ndc.x.toFixed(2)},${ndc.y.toFixed(2)}`
  } else {
    log.saidNonNull += 1
  }
  publish()
}

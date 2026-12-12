// ORCA-1718 stand-in: the reset-time check upstream's usage-limit card reads.
export function validResetAt(resetsAt: number | null | undefined): number | null {
  return resetsAt != null && Number.isFinite(new Date(resetsAt).getTime()) ? resetsAt : null
}

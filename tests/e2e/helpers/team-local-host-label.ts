/**
 * This machine as Team names it where the spec runs: the renderer reads "This Mac" when its user
 * agent says Mac, else "This computer" (src/renderer/src/lib/team-local-host-label.ts).
 */
export function teamLocalHostLabel(language: 'en' | 'es' = 'en'): string {
  const mac = process.platform === 'darwin'
  if (language === 'es') {
    return mac ? 'Esta Mac' : 'Esta computadora'
  }
  return mac ? 'This Mac' : 'This computer'
}

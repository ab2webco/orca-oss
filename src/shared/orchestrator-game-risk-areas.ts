/** The areas where a second-provider review is worth its cost (ORCA-1600). */
export const GAME_RISK_AREAS = [
  'accounts and credentials',
  'orchestration and the lead',
  'SSH',
  'remote wire',
  'release and CI'
] as const

export type GameRiskArea = (typeof GAME_RISK_AREAS)[number]

// Why whole path words: a substring would read `leader` as lead and `circle` as CI.
const WORDS: Record<GameRiskArea, readonly string[]> = {
  'accounts and credentials':
    'account accounts auth oauth credential credentials login token tokens secret secrets vault keychain keyring safestorage'.split(
      ' '
    ),
  'orchestration and the lead':
    'orchestration orchestrator lead dispatch federation federated'.split(' '),
  SSH: ['ssh'],
  'remote wire': 'remote relay wire protocol rpc'.split(' '),
  'release and CI': 'release releases ci workflows updater notarize signing'.split(' ')
}

/** A path's words: split on separators and camelCase, lowercased, plus its joined camelCase name. */
function wordsOf(path: string): Set<string> {
  const parts = path.split(/[\\/._\-\s]+/).filter(Boolean)
  const words = parts.flatMap((part) => [
    part.toLowerCase(),
    ...part
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(' ')
  ])
  return new Set(words)
}

/** The risky areas the changed paths touch, in GAME_RISK_AREAS order; none for a PR outside them. */
export function gameRiskAreasOf(paths: readonly string[]): GameRiskArea[] {
  const words = new Set(paths.flatMap((path) => [...wordsOf(path)]))
  return GAME_RISK_AREAS.filter((area) => WORDS[area].some((word) => words.has(word)))
}

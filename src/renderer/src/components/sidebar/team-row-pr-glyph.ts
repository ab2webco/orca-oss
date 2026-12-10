import type { TeamPullRequest } from '../../../../shared/team-panel-model-types'

export type TeamRowPrGlyph = 'merged' | 'failed' | 'running' | 'passed'

/** The glyph beside a row's PR number; null when CI has said nothing a row should show. */
export function teamRowPrGlyph(pr: Pick<TeamPullRequest, 'state' | 'ci'>): TeamRowPrGlyph | null {
  if (pr.state === 'merged') {
    return 'merged'
  }
  switch (pr.ci) {
    case 'failure':
      return 'failed'
    case 'pending':
      return 'running'
    case 'success':
      return 'passed'
    case 'neutral':
    case 'none':
      return null
  }
}

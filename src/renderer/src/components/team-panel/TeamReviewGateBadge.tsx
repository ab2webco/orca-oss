import { Badge } from '@/components/ui/badge'
import { statusToneBadgeClass } from '@/components/status-tone'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import type { GameReviewGate } from '../../../../shared/orchestrator-game-review-gate'
import { GAME_REVIEW_GATE_TONE } from '../../../../shared/orchestrator-game-review-gate-shown'

export function teamReviewGateText(gate: GameReviewGate): string {
  switch (gate) {
    case 'none':
      return translate('teamPanel.card.reviewGate.none', 'No review')
    // Why the PRs tab's keys: P5 already words these two gates there (ORCA-1517).
    case 'running':
      return translate('teamPanel.prs.reason.reviewing', 'Reviewing')
    case 'findings':
      return translate('teamPanel.prs.reason.findingsOpen', 'Findings open')
    case 'clean':
      return translate('teamPanel.card.reviewGate.clean', 'Review clean')
  }
}

/** Where the member's open PR stands with its independent reviewer, beside its PR chip (ORCA-1519). */
export function TeamReviewGateBadge({ gate }: { gate: GameReviewGate }): React.JSX.Element {
  return (
    <Badge
      variant="outline"
      data-team-pr-gate={gate}
      className={cn(statusToneBadgeClass(GAME_REVIEW_GATE_TONE[gate]))}
    >
      {teamReviewGateText(gate)}
    </Badge>
  )
}

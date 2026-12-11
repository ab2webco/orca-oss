import { getIntlLocale, translate } from '@/i18n/i18n'
import type { TeamSteward } from '../../../../shared/team-panel-steward'
import {
  teamStewardCacheText,
  teamStewardMomentText,
  teamStewardPlanText,
  teamStewardStampOf,
  teamStewardTimingText
} from './team-steward-text'

/** The steward's plan line and its latest moves, oldest first, in the open member card (ORCA-1242). */
export function TeamStewardSteps({
  row,
  explainer = true,
  limit
}: {
  row: TeamSteward
  /** When a new model or effort applies; the Home's folded log leaves it out (ORCA-1652). */
  explainer?: boolean
  /** Only the latest moves; all of them when unset. */
  limit?: number
}): React.JSX.Element {
  const plan = teamStewardPlanText(row)
  const notApplied = translate('teamPanel.steward.notApplied', 'not applied')
  const [now, locale] = [Date.now(), getIntlLocale()]
  const timeOf = (at: number): string => teamStewardStampOf(at, now, locale)
  const steps = limit === undefined ? row.steps : row.steps.slice(-limit)
  return (
    <div data-team-steward="" className="flex min-w-0 flex-col gap-0.5">
      {plan ? <span data-team-steward-plan={row.plan}>{plan}</span> : null}
      {row.cache ? (
        <span data-team-steward-cache={row.cache.warm ? 'warm' : 'cold'}>
          {teamStewardCacheText(row.cache, timeOf(row.cache.at))}
        </span>
      ) : null}
      {steps.length > 0 ? (
        <ol className="flex min-w-0 flex-col gap-0.5 text-muted-foreground">
          {steps.map((step) => (
            <li
              key={`${step.at}-${step.moment}`}
              data-team-steward-step={step.moment}
              className="break-words"
            >
              {`${timeOf(step.at)} ${teamStewardMomentText(step.moment)} · ${step.from} → ${step.to}`}
              {step.applied ? '' : ` (${notApplied})`}
            </li>
          ))}
        </ol>
      ) : null}
      {explainer ? <span className="text-muted-foreground">{teamStewardTimingText()}</span> : null}
    </div>
  )
}

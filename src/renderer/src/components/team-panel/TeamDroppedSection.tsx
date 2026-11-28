import { translate } from '@/i18n/i18n'
import type { TeamDroppedAgent } from '../../../../shared/team-panel-dropped-agents'
import { TeamHostName } from './TeamHostName'

function DroppedRow({ agent }: { agent: TeamDroppedAgent }): React.JSX.Element {
  return (
    <div
      data-team-dropped={agent.paneKey}
      className="flex min-w-0 flex-col gap-0.5 px-3 py-1.5 text-muted-foreground"
    >
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 whitespace-nowrap">
        <span className="min-w-0 truncate text-[13px] font-medium text-foreground">
          {agent.name}
        </span>
        {agent.ticket && agent.ticket !== agent.name ? (
          <code className="shrink-0 font-mono text-[11.5px]">{agent.ticket}</code>
        ) : null}
        <span data-team-host="" className="ml-auto shrink-0 text-right text-[11px]">
          <TeamHostName host={agent.host} />
        </span>
      </span>
      {agent.branch ? (
        <code className="min-w-0 truncate font-mono text-[11.5px]">{agent.branch}</code>
      ) : null}
    </div>
  )
}

/** Sessions the lead dropped: still running, out of the team until the lead adopts one (ORCA-1485). */
export function TeamDroppedSection({
  dropped
}: {
  dropped: readonly TeamDroppedAgent[] | undefined
}): React.JSX.Element | null {
  if (!dropped || dropped.length === 0) {
    return null
  }
  return (
    <section data-team-dropped-section="" className="mt-1.5 flex flex-col border-t border-border">
      <span className="px-3 pb-0.5 pt-2 text-xs text-muted-foreground">
        {translate('teamPanel.dropped.title', 'Dropped · {{count}}', { count: dropped.length })}
      </span>
      <p className="px-3 pb-1 text-[11.5px] text-muted-foreground">
        {translate(
          'teamPanel.dropped.hint',
          'Still running, out of the team until the lead adopts one back.'
        )}
      </p>
      {dropped.map((agent) => (
        <DroppedRow key={agent.paneKey} agent={agent} />
      ))}
    </section>
  )
}

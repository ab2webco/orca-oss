import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import type { TeamMachine } from '../../../../shared/team-panel-model-types'
import { connectRuntimeEnvironmentAndRecordStatus } from '@/components/status-bar/runtime-environment-explicit-connect'

const MINUTE_MS = 60_000
const CONNECT_TIMEOUT_MS = 15_000

function lastSignalText(lastSeenAt: number): string {
  const minutes = Math.max(1, Math.round((Date.now() - lastSeenAt) / MINUTE_MS))
  return minutes < 60
    ? translate('teamPanel.machines.lastSignalMinutes', 'Last signal {{count}} min ago', {
        count: minutes
      })
    : translate('teamPanel.machines.lastSignalHours', 'Last signal {{count}} h ago', {
        count: Math.floor(minutes / 60)
      })
}

/** V30's offline footer: when the host last answered, only if Orca saw it, and Reconnect. */
export function TeamMachineOffline({
  machine,
  pairedOnly
}: {
  machine: TeamMachine
  /** Solo lists SSH targets too, which have no Orca to dial; a team's hosts are all Orca hosts. */
  pairedOnly: boolean
}): React.JSX.Element | null {
  const [busy, setBusy] = useState(false)
  if (machine.reading.kind !== 'unreachable') {
    return null
  }
  const { lastSeenAt } = machine.reading
  const reconnectable =
    machine.host.kind === 'remote' && (!pairedOnly || machine.host.environmentId !== null)
  if (lastSeenAt === null && !reconnectable) {
    return null
  }
  const environmentId = machine.host.kind === 'remote' ? machine.host.environmentId : null
  const reconnect = (): void => {
    setBusy(true)
    // Why this host when known: redialing every paired host would interrupt the ones that answer.
    const dial = environmentId
      ? connectRuntimeEnvironmentAndRecordStatus(environmentId, CONNECT_TIMEOUT_MS)
      : window.api?.runtimeEnvironments?.retryConnectionsNow?.()
    void Promise.resolve(dial)
      .catch(() => undefined)
      .finally(() => setBusy(false))
  }
  return (
    <div data-team-machine-offline className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {lastSeenAt === null ? null : (
        <small data-team-machine-last-signal className="text-[12px] text-muted-foreground">
          {lastSignalText(lastSeenAt)}
        </small>
      )}
      {reconnectable ? (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="ml-auto"
          disabled={busy}
          data-team-machine-reconnect
          onClick={reconnect}
        >
          {translate('teamPanel.machines.reconnect', 'Reconnect')}
        </Button>
      ) : null}
    </div>
  )
}

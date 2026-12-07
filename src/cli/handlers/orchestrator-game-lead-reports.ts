import type { RuntimeClient } from '../runtime-client'
import {
  prepareOrchestrationCheckOutput,
  type OrchestrationCheckOutput
} from '../../shared/orchestration-check-output'
import { GAME_LEAD_REPORT_TYPES } from '../../shared/orchestrator-game-lead-brief'
import { fenceLeadReport } from './orchestrator-game-lead-report-fence'
import {
  codeOf,
  isConnectionLost,
  messageOf,
  RECONNECT_MS,
  START_AGAIN,
  type LeadWatchDeps
} from './orchestrator-game-lead-watch'

/** The lead's report wait inside `orca game watch --lead`, so the lead arms one watch, not two (ORCA-1338). */

export type LeadReportDeps = LeadWatchDeps & { flush: () => Promise<void> }

export const flushStdout = (): Promise<void> =>
  new Promise((resolve, reject) => {
    process.stdout.write('', (error) => (error ? reject(error) : resolve()))
  })

export const flushingLeadReportDeps = (deps: LeadWatchDeps): LeadReportDeps => ({
  ...deps,
  flush: flushStdout
})

const REPORT_WAIT_MS = 900_000
// Why slow: another wait holds the Run's mail until it ends, often a lead's old hand-armed report wait.
const HELD_RETRY_MS = 30_000

type CheckResult = OrchestrationCheckOutput

const RPC_CLI_NAMES: ReadonlySet<string> = new Set(['orca', 'orca-ide', 'orca-dev'])

const LEGACY_HELD_ALERT =
  'alert legacy mail reached the lead before a Run bound this pane: the host keeps it read-only, so the watch shows it unacked and keeps waiting. It is acked once a Run binds.'

/** Drops the messages a read-only peek already printed, so a Run that binds later does not repeat them. */
function withoutShown(result: CheckResult, shown: Set<string>): CheckResult {
  const messages = result.messages.filter((message) => !shown.delete(message.id))
  return messages.length === result.messages.length
    ? result
    : { ...result, messages, count: messages.length }
}

const isWorthALine = (result: CheckResult): boolean =>
  result.count > 0 ||
  (result.retired?.count ?? 0) > 0 ||
  (result.unansweredQuestions ?? []).length > 0

export type LeadReportCaller = {
  terminal: string | undefined
  paneKey: string | undefined
  /** The CLI the lead runs, so the reads a line names are not a bare `orca` that may be another program. */
  cli: string
}

/**
 * Waits on the lead's mail and prints each delivery as one `report <json>` line. The delivery is acked
 * by the next wait, sent only after the line is flushed, so a report is never acked unseen and the lead
 * never acks by hand. Reconnects through a lost runtime; the fleet loop says when it is lost.
 */
export async function watchLeadReports(
  client: RuntimeClient,
  caller: LeadReportCaller,
  deps: LeadReportDeps
): Promise<never> {
  const { terminal, paneKey, cli } = caller
  if (!terminal) {
    deps.print(
      "alert reports are not in this watch: this shell has no Orca terminal handle, so it cannot wait for them. Run it in the lead's pane; alerts keep coming."
    )
    // Why never settle: the race would end the alert loop too, and outside a pane alerts still matter.
    return new Promise<never>(() => {})
  }
  let ack: string | undefined
  let attempt = 0
  let isHeldReported = false
  let isLegacyHeld = false
  let isLegacyReported = false
  const shown = new Set<string>()
  const printReport = async (result: CheckResult): Promise<void> => {
    // Why fence after prepare: readInFull names the reads by the message's own size, not the fenced one.
    const prepared = prepareOrchestrationCheckOutput(result, terminal, false, cli)
    deps.print(`report ${JSON.stringify(fenceLeadReport(prepared))}`)
    await deps.flush()
  }
  for (;;) {
    try {
      if (isLegacyHeld) {
        // Why peek: the host refuses a consuming read while legacy mail is unread (ORCA-1554).
        const { result } = await client.call<CheckResult>('orchestration.check', {
          terminal,
          terminalPaneKey: paneKey,
          types: GAME_LEAD_REPORT_TYPES,
          peek: true
        })
        if (!isLegacyReported) {
          deps.print(LEGACY_HELD_ALERT)
          isLegacyReported = true
        }
        const unseen = result.messages.filter((message) => !shown.has(message.id))
        if (unseen.length > 0) {
          await printReport({ ...result, messages: unseen, count: unseen.length })
          unseen.forEach((message) => shown.add(message.id))
        }
        isLegacyHeld = false
        await deps.sleep(HELD_RETRY_MS)
        continue
      }
      const { result } = await client.call<CheckResult>('orchestration.check', {
        terminal,
        terminalPaneKey: paneKey,
        types: GAME_LEAD_REPORT_TYPES,
        // Why: the host accepts only these names, and ORCA_GAME_CLI can be a path.
        compatibilityCliCommand: RPC_CLI_NAMES.has(cli) ? cli : undefined,
        ack,
        wait: true,
        timeoutMs: REPORT_WAIT_MS
      })
      ack = undefined
      attempt = 0
      isHeldReported = false
      isLegacyReported = false
      const fresh = withoutShown(result, shown)
      if (isWorthALine(fresh)) {
        await printReport(fresh)
      }
      ack = result.deliveryId ?? undefined
      const compatibilityAck = result.legacyCompatibility?.ackMessageIds ?? []
      if (compatibilityAck.length > 0) {
        await client.call('orchestration.check', {
          terminal,
          compatibilityAck: JSON.stringify({
            messageIds: compatibilityAck,
            types: GAME_LEAD_REPORT_TYPES.split(',')
          })
        })
      }
    } catch (error) {
      const code = codeOf(error)
      // Why: a delivery the host no longer holds has nothing left to ack.
      if (code === 'stale_delivery' && ack) {
        ack = undefined
        continue
      }
      if (code === 'waiter_exists') {
        if (!isHeldReported) {
          deps.print(
            "alert another report wait holds the lead's mail: stop it, since game watch --lead now carries reports. It takes over when that wait ends."
          )
          isHeldReported = true
        }
        await deps.sleep(HELD_RETRY_MS)
        continue
      }
      if (code === 'legacy_read_only') {
        isLegacyHeld = true
        continue
      }
      if (!isConnectionLost(error)) {
        deps.print(
          `alert watch stopped: the report wait failed: ${messageOf(error)}. ${START_AGAIN}`
        )
        throw error
      }
      await deps.sleep(RECONNECT_MS[Math.min(attempt, RECONNECT_MS.length - 1)])
      attempt += 1
    }
  }
}

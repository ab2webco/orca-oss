// ORCA-1718 stand-in: upstream's worker banner; a bound worker is named in plain text since its pane-link title is not ported.
import { Button } from '@/components/ui/button'
import { workerKeepOpenLabel } from '@/runtime/agent-orchestration/worker-auto-close'
import type { Translate } from '@/i18n/use-translate'
import {
  formatWorkerAutoCloseCountdown,
  WORKER_AUTO_CLOSE_GRACE_MS,
  type WorkerAutoCloseState
} from '../../../../../shared/orchestration/workers/worker-auto-close'
import type { PaneTopBannerProps } from '../appearance/pane-top-banner/PaneTopWarningBanner'

/** A temporary orchestration worker's banner, the same in a terminal and a chat; null once kept open. */
export function workerAutoCloseBannerProps(
  state: WorkerAutoCloseState | null,
  nowMs: number,
  keepOpen: () => void,
  t: Translate,
  _environmentId: string | null = null
): PaneTopBannerProps | null {
  if (!state || state.kept) {
    return null
  }
  const countdown =
    state.closesAt === null ? null : formatWorkerAutoCloseCountdown(state.closesAt, nowMs)
  const boundName = state.boundTo
    ? t('components.orchestration.workerAutoClose.boundFallbackName', 'its worker')
    : null
  const title = boundName
    ? countdown === null
      ? t('components.orchestration.workerAutoClose.boundRunning', 'Closes with {{worker}}', {
          worker: boundName
        })
      : t(
          'components.orchestration.workerAutoClose.boundFinished',
          '{{worker}} finished · Closes in {{countdown}}',
          { worker: boundName, countdown }
        )
    : countdown === null
      ? t(
          'components.orchestration.workerAutoClose.bannerRunning',
          'Closes {{minutes}} min after finishing',
          { minutes: Math.round(WORKER_AUTO_CLOSE_GRACE_MS / 60_000) }
        )
      : t(
          'components.orchestration.workerAutoClose.bannerFinished',
          'Finished · closes in {{countdown}}',
          { countdown }
        )
  return {
    // Why empty while running: one live node that mounts empty is announced reliably when finishing
    // fills it; a pre-filled or re-mounted region may be skipped. The ticking countdown stays outside it.
    announcement:
      state.closesAt === null
        ? ''
        : t(
            'components.orchestration.workerAutoClose.bannerFinishedStatus',
            'Worker finished · closes soon'
          ),
    tone: 'quiet',
    title,
    progress:
      state.closesAt === null
        ? undefined
        : (Date.parse(state.closesAt) - nowMs) / WORKER_AUTO_CLOSE_GRACE_MS,
    actionPlacement: 'start',
    primaryAction: (
      // Why ghost, not ghost-muted: beside the muted title it must read as the action; a terminal pane recolours it to its surface.
      <Button type="button" variant="ghost" size="xs" onClick={keepOpen}>
        {workerKeepOpenLabel(t)}
      </Button>
    )
  }
}

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useModalReturnFocus } from '@/hooks/useModalReturnFocus'
import { isCodexSharedServerWarningEnabled } from '../../../../../../shared/agent-launch/startup/codex-terminal-server-isolation'
import type { CodexSharedServerStatus } from '../../../../../../shared/agent-launch/startup/codex-shared-server-command'
import { makePaneKey } from '../../../../../../shared/stable-pane-id'
import {
  PaneBannerLearnMore,
  PaneTopWarningBanner
} from '../../appearance/pane-top-banner/PaneTopWarningBanner'
import { CodexSharedServerFixDialog } from './CodexSharedServerFixDialog'

// Why a ladder: Codex joins or starts the server a few seconds after its process appears.
export const CODEX_SHARED_SERVER_CHECK_DELAYS_MS = [1_000, 4_000, 10_000] as const

/** Asks on the ladder until an answer is yes; returns a cancel that drops any later answer. */
export function askUntilOnSharedServer(
  ask: (ptyId: string) => Promise<CodexSharedServerStatus>,
  ptyId: string,
  onJoined: (status: CodexSharedServerStatus) => void
): () => void {
  let cancelled = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = (attempt: number): void => {
    timer = setTimeout(() => {
      void ask(ptyId)
        .catch((): CodexSharedServerStatus => ({ joined: false }))
        .then((status) => {
          if (cancelled) {
            return
          }
          if (status.joined) {
            onJoined(status)
          } else if (attempt + 1 < CODEX_SHARED_SERVER_CHECK_DELAYS_MS.length) {
            schedule(attempt + 1)
          }
        })
    }, CODEX_SHARED_SERVER_CHECK_DELAYS_MS[attempt])
  }
  schedule(0)
  return () => {
    cancelled = true
    clearTimeout(timer)
  }
}

function usePaneCodexSharedServerStatus(
  ptyId: string,
  enabled: boolean,
  recheck: number
): CodexSharedServerStatus | null {
  const [status, setStatus] = useState<CodexSharedServerStatus | null>(null)
  useEffect(() => {
    if (!enabled) {
      return
    }
    const cancel = askUntilOnSharedServer(window.api.pty.isCodexOnSharedServer, ptyId, setStatus)
    return () => {
      cancel()
      setStatus(null)
    }
  }, [enabled, ptyId, recheck])
  return enabled ? status : null
}

/**
 * Upstream 1.4.309's warning on a typed `codex` that joined Codex's shared server. Ours drops the
 * opened-before-the-wrapper variant: our daemon protocol did not version the --no-daemon wrapper.
 * Dismiss lasts for this process, since the component is keyed by its pty id.
 */
export function CodexSharedServerBanner({
  ptyId,
  tabId,
  leafId
}: {
  ptyId: string
  tabId: string
  leafId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const paneKey = makePaneKey(tabId, leafId)
  const [dismissed, setDismissed] = useState(false)
  const warningEnabled = useAppStore(
    (state) => state.settings !== null && isCodexSharedServerWarningEnabled(state.settings)
  )
  // Why either signal: a typed codex is seen by the process read, or by its hooks when that read has no command marks.
  const codexInPane = useAppStore(
    (state) =>
      state.paneForegroundAgentByPaneKey[paneKey]?.agent === 'codex' ||
      state.agentStatusByPaneKey.get(paneKey)?.agentType === 'codex'
  )
  // Why a recheck: after the fix stops the server, the banner hides unless a new one is joined.
  const [recheck, setRecheck] = useState(0)
  const status = usePaneCodexSharedServerStatus(
    ptyId,
    warningEnabled && codexInPane && !dismissed,
    recheck
  )
  const [fixOpen, setFixOpen] = useState(false)
  // Why: the dialog has no Radix trigger, so closing it would leave focus on document.body.
  const { captureReturnFocus } = useModalReturnFocus(fixOpen)
  const showFix = (): void => {
    captureReturnFocus()
    setFixOpen(true)
  }
  // Keep an open dialog mounted after Codex ends so it closes normally and returns focus.
  if (!status?.joined && !fixOpen) {
    return null
  }
  return (
    <>
      {status?.joined ? (
        <PaneTopWarningBanner
          title={t(
            'terminal.codexSharedServerBanner.title',
            'This Codex is sharing a server with your other Codex tabs'
          )}
          body={
            <>
              {t(
                'terminal.codexSharedServerBanner.body',
                'Sessions may end unexpectedly, and agent status may be wrong.'
              )}{' '}
              <PaneBannerLearnMore onClick={showFix} />
            </>
          }
          primaryAction={
            <Button type="button" variant="outline" size="xs" onClick={showFix}>
              {t('terminal.codexSharedServerBanner.fix', 'Fix')}
            </Button>
          }
          onDismiss={() => setDismissed(true)}
          onDontShowAgain={() =>
            void useAppStore.getState().updateSettings({ codexSharedServerWarning: false })
          }
        />
      ) : null}
      <CodexSharedServerFixDialog
        ptyId={ptyId}
        open={fixOpen}
        onOpenChange={(open) => setFixOpen(open)}
        onServerStopped={() => setRecheck((count) => count + 1)}
      />
    </>
  )
}

import { useState } from 'react'
import { ExternalLink, LogIn } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { translate } from '@/i18n/i18n'
import type { NativeChatTuiPanelControl } from './use-native-chat-tui-panel'

const CARD_FRAME =
  'flex w-full flex-col gap-2 rounded-lg border border-input bg-card px-4 py-3 shadow-xs'

/** A signed-out pane: one button runs Claude's own /login, which then shows as the card below. */
export function NativeChatTuiSignedOutCard({
  control
}: {
  control: NativeChatTuiPanelControl
}): React.JSX.Element {
  return (
    <div className="shrink-0 bg-background" data-testid="native-chat-tui-signed-out">
      <div className="mx-auto w-full max-w-4xl px-3 pt-2 pb-1 sm:px-4">
        <div className={`${CARD_FRAME} sm:flex-row sm:items-center`}>
          <LogIn className="size-4 shrink-0 text-muted-foreground" />
          <p className="min-w-0 flex-1 text-sm text-foreground">
            {translate(
              'components.native-chat.tuiPanel.login.signedOut',
              "Claude isn't signed in in this pane."
            )}
          </p>
          <Button
            type="button"
            size="sm"
            disabled={control.busy}
            onClick={() => control.submitText('/login')}
          >
            {translate('components.native-chat.tuiPanel.login.signIn', 'Sign in')}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Claude Code's /login as a card: the methods, then the sign-in link and the code field (ORCA-1687, S4). */
export function NativeChatTuiLoginCard({
  control
}: {
  control: NativeChatTuiPanelControl
}): React.JSX.Element {
  const { panel, busy } = control
  const [code, setCode] = useState('')
  return (
    <div className="shrink-0 bg-background" data-testid="native-chat-tui-login">
      <div className="mx-auto w-full max-w-4xl px-3 pt-2 pb-1 sm:px-4">
        <div className={CARD_FRAME}>
          <div className="flex items-center gap-2">
            <LogIn className="size-4 shrink-0 text-muted-foreground" />
            <p className="min-w-0 flex-1 text-sm font-semibold text-foreground">{panel.title}</p>
            <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={control.close}>
              {translate('components.native-chat.tuiPanel.login.cancel', 'Cancel')}
            </Button>
          </div>
          {panel.body.map((paragraph) => (
            <p key={paragraph} className="text-xs text-muted-foreground">
              {paragraph}
            </p>
          ))}
          {panel.rows.length > 0 ? (
            <div className="flex flex-col">
              {panel.rows.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  disabled={busy}
                  onClick={() => control.choose(row)}
                  className="flex flex-col items-start rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  <span className="text-sm text-foreground">{row.label}</span>
                  {row.detail ? (
                    <span className="text-xs text-muted-foreground">{row.detail}</span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
          {panel.url ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="self-start"
              onClick={() => void window.api.shell.openUrl(panel.url ?? '')}
            >
              <ExternalLink />
              {translate('components.native-chat.tuiPanel.login.openPage', 'Open the sign-in page')}
            </Button>
          ) : null}
          {panel.input ? (
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                if (code.trim()) {
                  control.submitText(code.trim())
                  setCode('')
                }
              }}
            >
              <Input
                value={code}
                autoFocus
                placeholder={translate(
                  'components.native-chat.tuiPanel.login.codePlaceholder',
                  'Paste the code from the sign-in page'
                )}
                onChange={(event) => setCode(event.target.value)}
              />
              <Button type="submit" size="sm" disabled={busy || !code.trim()}>
                {translate('components.native-chat.tuiPanel.login.sendCode', 'Sign in')}
              </Button>
            </form>
          ) : null}
        </div>
      </div>
    </div>
  )
}

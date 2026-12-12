// ORCA-1718 stand-in: our build has no connector pages, so no browser choice is ever offered.
import type { BotRef } from '@/lib/bot-hosts'

/** Where a connector's page opens: the regular browser, Orca's own, or the paired client's. */
export type ConnectorBrowser = 'regular' | 'local' | 'paired'

export function ConnectorPageBrowserPicker(
  _props: {
    bot: BotRef
    service: string
    label: string
    choices: readonly ConnectorBrowser[]
    className?: string
    size?: 'default' | 'sm' | 'xs'
    autoFocus?: boolean
    disabled?: boolean
    ariaLabel?: string
    onOpened?: (destination: ConnectorBrowser) => void
    /** A last menu item that copies the page's link, to open it in another browser or device. */
    onCopyLink?: () => void
  } & (
    | { url: string; getUrl?: never; onChoose?: never }
    | { url?: never; getUrl: () => Promise<string | null>; onChoose?: never }
    | { url?: never; getUrl?: never; onChoose: (destination: ConnectorBrowser) => void }
  )
): React.JSX.Element | null {
  return null
}

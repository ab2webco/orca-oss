// ORCA-1718 stand-in: our build has no connector rows, only upstream's status dot the webhook card shows.
import { LoaderCircle } from 'lucide-react'

export type BotConnectorStatusTone = 'connected' | 'attention' | 'neutral' | 'warning'

const STATUS_DOT_CLASSES: Record<BotConnectorStatusTone, string> = {
  connected: 'size-1.5 shrink-0 rounded-full bg-status-success',
  attention: 'size-1.5 shrink-0 rounded-full bg-foreground',
  neutral: 'size-1.5 shrink-0 rounded-full bg-muted-foreground',
  warning: 'size-1.5 shrink-0 rounded-full bg-status-warning'
}

export function ConnectorStatus(props: {
  label: string
  tone: BotConnectorStatusTone
  checking: boolean
}): React.JSX.Element {
  if (props.checking) {
    return <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" />
  }
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground">
      <span className={STATUS_DOT_CLASSES[props.tone]} aria-hidden />
      {props.label}
    </span>
  )
}

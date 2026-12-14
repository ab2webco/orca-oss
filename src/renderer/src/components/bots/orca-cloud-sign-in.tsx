// ORCA-1718 stand-in: our build has no bot connectors to sign in for, so the line says why without a Sign in button.
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/class-names'

/** "<what> connects through Orca Cloud. Sign in to Orca to continue." */
export function orcaCloudSignInReason(what: 'slack' | 'github' | 'linear' | 'discord'): string {
  switch (what) {
    case 'slack':
      return translate(
        'bots.cloudSignIn.slack',
        'Slack connects through Orca Cloud. Sign in to Orca to continue.'
      )
    case 'github':
      return translate(
        'bots.cloudSignIn.github',
        'GitHub connects through Orca Cloud. Sign in to Orca to continue.'
      )
    case 'linear':
      return translate(
        'bots.cloudSignIn.linear',
        'Linear connects through Orca Cloud. Sign in to Orca to continue.'
      )
    case 'discord':
      return translate(
        'bots.cloudSignIn.discord',
        'Discord connects through Orca Cloud. Sign in to Orca to continue.'
      )
  }
}

export function OrcaCloudSignInLine({
  text,
  className
}: {
  text: string
  onSignedIn?: () => unknown
  link?: boolean
  className?: string
}): React.JSX.Element {
  return (
    <p role="status" className={cn('text-xs text-muted-foreground', className)}>
      {text}
    </p>
  )
}

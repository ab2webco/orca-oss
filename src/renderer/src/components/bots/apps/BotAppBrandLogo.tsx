// ORCA-1718 stand-in: our build bundles no app logos, so a connector draws its monochrome mark where we have one.
import type { ComponentType } from 'react'
import { cn } from '@/lib/class-names'
import { DiscordIcon } from '../../icons/DiscordIcon'
import { GitHubIcon } from '../../icons/GitHubIcon'
import { LinearIcon } from '../../icons/LinearIcon'
import { SlackIcon } from '../../icons/SlackIcon'

const MARKS: Readonly<Record<string, ComponentType<{ className?: string }>>> = {
  slack: SlackIcon,
  discord: DiscordIcon,
  linear: LinearIcon,
  github: GitHubIcon
}

const MARK_SIZE = {
  xs: 'size-3.5',
  sm: 'size-3.5',
  md: 'size-5',
  catalog: 'size-6',
  lg: 'size-6.5'
} as const

/** A connector's black-and-white mark in the text colour, as a chat row's icon; nothing without one. */
export function BotAppBrandMark({
  id,
  className
}: {
  id: string
  className?: string
}): React.JSX.Element | null {
  const Icon = MARKS[id]
  return Icon ? <Icon className={className} /> : null
}

/** An app's mark in the text colour, else an empty box of its size. */
export function BotAppBrandLogo({
  app,
  size = 'md'
}: {
  /** A connector, or an MCP app by its id. */
  app: { id: string; Icon?: ComponentType<{ className?: string }> }
  size?: 'xs' | 'sm' | 'md' | 'catalog' | 'lg'
}): React.JSX.Element {
  const Icon = app.Icon ?? MARKS[app.id]
  const box = MARK_SIZE[size]
  return Icon ? (
    <Icon className={cn(box, 'text-foreground')} />
  ) : (
    <span className={box} aria-hidden />
  )
}

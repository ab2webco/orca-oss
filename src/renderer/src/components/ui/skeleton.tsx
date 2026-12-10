import * as React from 'react'
import { cn } from '@/lib/utils'

// Why foreground/10, not muted: muted sits 5 of 255 from the sidebar in light and read as nothing.
function Skeleton({ className, ...props }: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      data-slot="skeleton"
      className={cn('animate-pulse rounded-md bg-foreground/10', className)}
      {...props}
    />
  )
}

export { Skeleton }

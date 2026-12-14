import React, { useEffect, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

/** Why a delay: a read that answers within it shows no flash; a slower one shows rows, never a jump. */
const SKELETON_DELAY_MS = 150

function useShownAfterDelay(): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  return shown
}

/** Rows the height of the team's agent rows: a face, a name line and a status line. */
export function TeamSkeletonRows({
  count = 3,
  label
}: {
  count?: number
  /** Read to screen readers while the rows stand in. */
  label: string
}): React.JSX.Element {
  const shown = useShownAfterDelay()
  return (
    <div
      data-team-skeleton=""
      role="status"
      aria-label={label}
      className="flex flex-col gap-1 px-3 py-2"
    >
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className={shown ? 'flex h-10 items-center gap-2.5' : 'h-10'}
          aria-hidden="true"
        >
          {shown ? (
            <>
              <Skeleton className="size-6 shrink-0 rounded-full" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Skeleton className="h-2.5 w-2/5" />
                <Skeleton className="h-2 w-3/5" />
              </div>
            </>
          ) : null}
        </div>
      ))}
    </div>
  )
}

/** The agent Home while it reads: its header, then section rows, in the same place they will draw. */
export function AgentHomeSkeleton({ label }: { label: string }): React.JSX.Element {
  const shown = useShownAfterDelay()
  return (
    <div data-agent-home-skeleton="" role="status" aria-label={label} className="flex flex-col">
      <div className="flex items-start gap-2.5 px-3 pb-2 pt-3" aria-hidden="true">
        {shown ? (
          <>
            <Skeleton className="size-10 shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-1">
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-2.5 w-3/4" />
            </div>
          </>
        ) : (
          <div className="h-10" />
        )}
      </div>
      <TeamSkeletonRows label={label} count={3} />
    </div>
  )
}

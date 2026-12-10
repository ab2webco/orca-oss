import type React from 'react'

/** A row's meta as `model · a · b`; the model is mono, as V28 sets it. */
export function MetaLine({
  model,
  parts
}: {
  model: string | null
  parts: (string | null)[]
}): React.JSX.Element | null {
  const shown = parts.filter((part): part is string => Boolean(part))
  if (!model && shown.length === 0) {
    return null
  }
  return (
    // Why wrap, not cut: at 320 the phase and age matter more than one line.
    <span
      data-team-meta=""
      className="flex min-w-0 flex-wrap items-center gap-x-1 text-[11.5px] text-muted-foreground/80"
    >
      {model ? (
        // Why wrap: a routed model (`Sonnet 5.5 → Opus 5.5 · high`) is wider than a 320 card.
        <code data-team-model="" className="min-w-0 break-words font-mono">
          {model}
        </code>
      ) : null}
      {shown.length > 0 ? (
        <span className="min-w-0 break-words">{`${model ? '· ' : ''}${shown.join(' · ')}`}</span>
      ) : null}
    </span>
  )
}

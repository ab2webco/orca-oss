import React from 'react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { observeElementsResize } from '@/lib/dom/shared-resize-observer'
import { NativeChatMarkdown } from '@/components/native-chat/markdown/NativeChatMarkdown'
import { NativeChatMentionNamesContext } from '@/components/native-chat/native-chat-markdown-mentions'
import { gameTeamReadableText } from '../../../../shared/orchestrator-game-team-readable'

const NO_NAMES: readonly string[] = []

/** The team's names that draw as `@name` chips in a post. */
export const GameTeamMentionNamesContext = React.createContext<readonly string[]>(NO_NAMES)

/**
 * A post's words as the native chat draws them, cut at a few lines with Show more (ORCA-1754);
 * SHAs and repo paths are dropped where the person reads.
 */
export function GameTeamPostText({
  text,
  className,
  muted = false
}: {
  text: string
  className?: string
  /** A quieter body, as an answered question's answer. */
  muted?: boolean
}): React.JSX.Element {
  const body = React.useRef<HTMLDivElement | null>(null)
  const [cut, setCut] = React.useState(false)
  const [full, setFull] = React.useState(false)
  const names = React.useContext(GameTeamMentionNamesContext)
  const content = React.useMemo(() => gameTeamReadableText(text), [text])
  React.useLayoutEffect(() => {
    const node = body.current
    if (!node || full) {
      return
    }
    const measure = (): void => setCut(node.scrollHeight > node.clientHeight + 1)
    measure()
    // Why: a narrower panel rewraps the words past the cut.
    return observeElementsResize([node, ...Array.from(node.children)], measure)
  }, [content, full])
  return (
    <div data-team-post-text="" className={className}>
      <div
        ref={body}
        className={cn(
          'min-w-0 text-[13px] leading-5 break-words [overflow-wrap:anywhere]',
          muted && 'text-muted-foreground',
          !full && 'max-h-[120px] overflow-hidden',
          !full && cut && '[mask-image:linear-gradient(to_bottom,#000_calc(100%-40px),transparent)]'
        )}
      >
        <NativeChatMentionNamesContext.Provider value={names.length > 0 ? names : null}>
          <NativeChatMarkdown content={content} variant="document" renderImages={false} />
        </NativeChatMentionNamesContext.Provider>
      </div>
      {cut || full ? (
        <button
          type="button"
          aria-expanded={full}
          data-team-post-more=""
          className="mt-1 rounded-sm text-xs font-medium text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          onClick={() => setFull(!full)}
        >
          {full
            ? translate('auto.components.game-inbox.GameTeamPostText.showLess', 'Show less')
            : translate('auto.components.game-inbox.GameTeamPostText.showMore', 'Show more')}
        </button>
      ) : null}
    </div>
  )
}

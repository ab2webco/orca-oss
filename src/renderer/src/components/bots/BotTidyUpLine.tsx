// ORCA-1718 stand-in: our build has no bot memory review, so the tidy-up line states its change count as plain text.
import { useTranslate } from '@/i18n/use-translate'
import type { BotTidyUpNote } from '../../../../shared/bots/bot-tidy-up'

export function BotTidyUpLine({ note }: { note: BotTidyUpNote }): React.JSX.Element {
  const t = useTranslate()
  const changes = t('components.native-chat.tidyUp.changes', '{{count}} changes', {
    count: note.changes,
    defaultValue_one: '{{count}} change'
  })
  return (
    <p className="min-w-0 max-w-full text-sm text-chat-foreground-faint">
      {t('components.native-chat.tidyUp.tidiedMemory', 'Tidied memory')}
      {' · '}
      {changes}
    </p>
  )
}

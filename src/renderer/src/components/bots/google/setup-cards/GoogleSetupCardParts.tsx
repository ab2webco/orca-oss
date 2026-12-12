// ORCA-1718 stand-in: upstream's receipt line alone; our build has no Google setup cards.
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

/** An answered card's receipt, right-aligned; `onChange` reopens the choice. */
export function GoogleSetupReceipt({
  text,
  onChange
}: {
  text: string
  onChange?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mt-1 flex justify-end gap-1 text-xs text-chat-foreground-faint">
      <span>{text}</span>
      {onChange ? (
        <>
          <span aria-hidden>·</span>
          {/* Our Button has no inline-text size; this matches the receipt's line height. */}
          <Button variant="link" size="xs" className="h-auto p-0" onClick={onChange}>
            {t('bots.googleSetup.receipt.change', 'Change')}
          </Button>
        </>
      ) : null}
    </div>
  )
}

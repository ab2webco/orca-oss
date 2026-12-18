import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { translate } from '@/i18n/i18n'

type WindowCloseDialogProps = {
  open: boolean
  /** Paired-host panes are not ended by a window close; the dialog says so. */
  hasPairedHostTerminals: boolean
  ending: boolean
  onEndSessions: () => void
  onKeepRunning: () => void
  onCancel: () => void
}

/** Asked when the window's X would leave running terminals behind (ORCA-1806). */
export default function WindowCloseDialog({
  open,
  hasPairedHostTerminals,
  ending,
  onEndSessions,
  onKeepRunning,
  onCancel
}: WindowCloseDialogProps): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !ending) {
          onCancel()
        }
      }}
    >
      <DialogContent className="max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="text-sm">
            {translate('windowClose.title', 'Close window?')}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {translate(
              'windowClose.description',
              'Terminals in this window are still running, including any agents. End them, or keep them running in the background and they come back when the window reopens.'
            )}
          </DialogDescription>
          {hasPairedHostTerminals ? (
            <DialogDescription className="text-xs">
              {translate(
                'windowClose.pairedHostNote',
                'Team members on paired hosts keep working either way.'
              )}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={ending} onClick={onCancel}>
            {translate('windowClose.cancel', 'Cancel')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={ending}
            onClick={onKeepRunning}
          >
            {translate('windowClose.keepRunning', 'Keep running')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            autoFocus
            disabled={ending}
            onClick={onEndSessions}
          >
            {translate('windowClose.endSessions', 'End sessions and close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

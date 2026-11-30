import React, { useRef, useState } from 'react'
import { ExternalLink, Github } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useMountedRef } from '@/hooks/useMountedRef'
import { translate } from '@/i18n/i18n'
import { ORCA_REPOSITORY_URL } from '../../../../shared/orca-repository-url'

const GITHUB_ISSUES_URL = `${ORCA_REPOSITORY_URL}/issues/`

type SidebarFeedbackDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

function openExternalUrl(url: string): void {
  void window.api.shell.openUrl(url)
}

export function SidebarFeedbackDialog({
  open,
  onOpenChange
}: SidebarFeedbackDialogProps): React.JSX.Element {
  const [feedback, setFeedback] = useState('')
  const [isOpening, setIsOpening] = useState(false)
  const mountedRef = useMountedRef()
  const feedbackTextareaRef = useRef<HTMLTextAreaElement>(null)

  const handleSubmit = async (): Promise<void> => {
    if (isOpening) {
      return
    }
    const trimmed = feedback.trim()
    if (!trimmed) {
      toast.warning(
        translate(
          'auto.components.sidebar.SidebarFeedbackDialog.a2fd890d9e',
          'Please enter feedback before submitting.'
        )
      )
      return
    }

    setIsOpening(true)
    try {
      // Why main composes it: the report carries the app version and OS release,
      // which only the main process can state for the running build.
      const draft = await window.api.feedback.composeIssue({ feedback: trimmed })
      // Why the clipboard fallback: a long report does not survive a prefilled
      // URL, and dropping it silently is exactly the failure this replaced.
      if (!draft.bodyInUrl) {
        await window.api.ui.writeClipboardText(draft.body)
      }
      await window.api.shell.openUrl(draft.url)
      if (mountedRef.current) {
        toast.success(
          draft.bodyInUrl
            ? translate(
                'auto.components.sidebar.SidebarFeedbackDialog.issueComposerOpened',
                'Opened a GitHub issue with your report. Add screenshots there and submit it.'
              )
            : translate(
                'auto.components.sidebar.SidebarFeedbackDialog.issueBodyCopied',
                'Your report was too long to prefill — it is on your clipboard. Paste it into the GitHub issue.'
              )
        )
        setFeedback('')
        onOpenChange(false)
      }
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          translate(
            'auto.components.sidebar.SidebarFeedbackDialog.issueComposerFailed',
            'Could not open the GitHub issue form. Try again, or use the GitHub issues link above.'
          )
        )
      }
      console.error('Failed to open the feedback issue form:', err)
    } finally {
      if (mountedRef.current) {
        setIsOpening(false)
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100vh-3rem)] overflow-y-auto scrollbar-sleek sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          feedbackTextareaRef.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-sm">
            {translate('auto.components.sidebar.SidebarFeedbackDialog.0eb643f07f', 'Send Feedback')}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {translate(
              'auto.components.sidebar.SidebarFeedbackDialog.a828fa4aee',
              "Share what's working, what's broken, or what Orca Lab should do next."
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 rounded-md border border-border/70 bg-muted/30 p-3">
          <div className="text-xs font-medium text-foreground">
            {translate(
              'auto.components.sidebar.SidebarFeedbackDialog.9b33530b3d',
              'Other ways to reach us'
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => openExternalUrl(GITHUB_ISSUES_URL)}
            >
              <Github className="size-3.5" />
              {translate(
                'auto.components.sidebar.SidebarFeedbackDialog.d245c4ef6c',
                'GitHub issues'
              )}
              <ExternalLink className="size-3.5" />
            </Button>
          </div>
        </div>

        <textarea
          ref={feedbackTextareaRef}
          value={feedback}
          onChange={(event) => setFeedback(event.target.value)}
          placeholder={translate(
            'auto.components.sidebar.SidebarFeedbackDialog.d46ddd66fc',
            'What could we improve?'
          )}
          rows={7}
          className="min-h-32 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        />

        <div className="min-h-9 rounded-md border border-border/70 bg-muted/30 px-3 py-2">
          <div className="text-xs text-muted-foreground">
            {translate(
              'auto.components.sidebar.SidebarFeedbackDialog.opensPublicIssue',
              'Continue opens a public issue in github.com/ab2webco/orca-oss, prefilled with your message and this build. Attach screenshots there before you submit it.'
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isOpening}>
            {translate('auto.components.sidebar.SidebarFeedbackDialog.8bf619e4cf', 'Cancel')}
          </Button>
          <Button onClick={() => void handleSubmit()} disabled={isOpening || !feedback.trim()}>
            {isOpening
              ? translate('auto.components.sidebar.SidebarFeedbackDialog.openingIssue', 'Opening…')
              : translate(
                  'auto.components.sidebar.SidebarFeedbackDialog.continueOnGitHub',
                  'Continue on GitHub'
                )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

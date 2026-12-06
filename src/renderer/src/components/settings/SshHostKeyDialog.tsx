import React, { useCallback, useState } from 'react'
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
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { SSH_HOST_KEY_ACCEPT, type SshCredentialRequest } from '../../../../shared/ssh-types'

export function SshHostKeyDialog({
  request
}: {
  request: SshCredentialRequest
}): React.JSX.Element | null {
  const targetLabels = useAppStore((s) => s.sshTargetLabels)
  const removeRequest = useAppStore((s) => s.removeSshCredentialRequest)
  const [submitting, setSubmitting] = useState(false)

  const answer = useCallback(
    async (trust: boolean) => {
      setSubmitting(true)
      try {
        await window.api.ssh.submitCredential({
          requestId: request.requestId,
          value: trust ? SSH_HOST_KEY_ACCEPT : null
        })
        removeRequest(request.requestId)
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : translate('ssh.hostKeyPrompt.answerFailed', 'Failed to answer the host key prompt')
        )
        setSubmitting(false)
      }
    },
    [request.requestId, removeRequest]
  )

  const hostKey = request.hostKey
  if (!hostKey) {
    return null
  }
  const label = targetLabels.get(request.targetId) ?? request.targetId
  const address = hostKey.port === 22 ? hostKey.host : `${hostKey.host}:${hostKey.port}`
  const rows = [
    { name: translate('ssh.hostKeyPrompt.host', 'Host'), value: address },
    { name: translate('ssh.hostKeyPrompt.keyType', 'Key type'), value: hostKey.keyType },
    { name: translate('ssh.hostKeyPrompt.fingerprint', 'Fingerprint'), value: hostKey.fingerprint }
  ]

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && !submitting && void answer(false)}>
      {/* Why: same layer as the credential prompt, above any open popover (z-60) or menu (z-70). */}
      <DialogContent
        showCloseButton={false}
        overlayClassName="!z-[140]"
        className="!z-[150] sm:max-w-xl"
        data-testid="ssh-host-key-dialog"
      >
        <DialogHeader>
          <DialogTitle className="text-sm">
            {translate('ssh.hostKeyPrompt.title', 'Trust this SSH host?')}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {translate(
              'ssh.hostKeyPrompt.description',
              "Orca has no record of {{label}}'s host key. Compare the fingerprint with the server's before you connect.",
              { label }
            )}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-md border px-3 py-2 text-xs">
          {rows.map((row) => (
            <React.Fragment key={row.name}>
              <dt className="text-muted-foreground">{row.name}</dt>
              <dd className="min-w-0 break-all font-mono select-text">{row.value}</dd>
            </React.Fragment>
          ))}
        </dl>
        <DialogFooter className="mt-1">
          {/* Why: Refuse comes first so the dialog's initial focus lands on it and a stray Enter never trusts a key. */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void answer(false)}
            disabled={submitting}
          >
            {translate('ssh.hostKeyPrompt.refuse', 'Cancel')}
          </Button>
          <Button size="sm" onClick={() => void answer(true)} disabled={submitting}>
            {translate('ssh.hostKeyPrompt.accept', 'Trust and connect')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

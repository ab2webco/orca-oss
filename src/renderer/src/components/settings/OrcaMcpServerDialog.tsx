import { useState } from 'react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { OrcaMcpServerInput } from '../../../../shared/orca-mcp-servers'
import { orcaMcpServerInputOf, type OrcaMcpServerDraft } from './orca-mcp-server-form'

/** Add or edit one of Orca's own servers. Why one line per entry: no quoting rules to learn. */
export function OrcaMcpServerDialog({
  initial,
  onSave,
  onClose
}: {
  initial: OrcaMcpServerDraft
  onSave: (input: OrcaMcpServerInput) => Promise<string | null>
  onClose: () => void
}): React.JSX.Element {
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<OrcaMcpServerDraft>): void =>
    setDraft((one) => ({ ...one, ...patch }))
  const isHttp = draft.transport === 'http'

  const save = async (): Promise<void> => {
    setSaving(true)
    const failure = await onSave(orcaMcpServerInputOf(draft))
    setSaving(false)
    if (failure === null) {
      onClose()
    } else {
      setError(failure)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {draft.id
              ? translate('auto.components.settings.mcpServers.editTitle', 'Edit server')
              : translate('auto.components.settings.mcpServers.addTitle', 'Add a server')}
          </DialogTitle>
          <DialogDescription>
            {translate(
              'auto.components.settings.mcpServers.formHint',
              'Applies to new sessions. Saved tokens are never shown again.'
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="mcp-name">
              {translate('auto.components.settings.mcpServers.name', 'Name')}
            </Label>
            <Input
              id="mcp-name"
              value={draft.name}
              onChange={(event) => set({ name: event.target.value })}
            />
          </div>
          <div
            className="flex gap-2"
            role="radiogroup"
            aria-label={translate('auto.components.settings.mcpServers.transport', 'Type')}
          >
            {(['stdio', 'http'] as const).map((one) => (
              <Button
                key={one}
                type="button"
                size="sm"
                role="radio"
                aria-checked={draft.transport === one}
                variant={draft.transport === one ? 'secondary' : 'outline'}
                onClick={() => set({ transport: one })}
              >
                {one === 'stdio'
                  ? translate('auto.components.settings.mcpServers.stdio', 'Command')
                  : translate('auto.components.settings.mcpServers.http', 'URL')}
              </Button>
            ))}
          </div>
          {isHttp ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="mcp-url">
                  {translate('auto.components.settings.mcpServers.url', 'URL')}
                </Label>
                <Input
                  id="mcp-url"
                  value={draft.url}
                  onChange={(event) => set({ url: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mcp-headers">
                  {translate(
                    'auto.components.settings.mcpServers.headers',
                    'Headers (Name: value, one per line)'
                  )}
                </Label>
                <Textarea
                  id="mcp-headers"
                  rows={3}
                  value={draft.headers}
                  onChange={(event) => set({ headers: event.target.value })}
                />
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="mcp-command">
                  {translate('auto.components.settings.mcpServers.command', 'Command')}
                </Label>
                <Input
                  id="mcp-command"
                  value={draft.command}
                  onChange={(event) => set({ command: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mcp-args">
                  {translate(
                    'auto.components.settings.mcpServers.args',
                    'Arguments (one per line)'
                  )}
                </Label>
                <Textarea
                  id="mcp-args"
                  rows={3}
                  value={draft.args}
                  onChange={(event) => set({ args: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mcp-env">
                  {translate(
                    'auto.components.settings.mcpServers.env',
                    'Environment (KEY=value, one per line)'
                  )}
                </Label>
                <Textarea
                  id="mcp-env"
                  rows={3}
                  value={draft.env}
                  onChange={(event) => set({ env: event.target.value })}
                />
              </div>
            </>
          )}
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {translate('auto.components.settings.mcpServers.cancel', 'Cancel')}
          </Button>
          <Button disabled={saving} onClick={() => void save()}>
            {translate('auto.components.settings.mcpServers.save', 'Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

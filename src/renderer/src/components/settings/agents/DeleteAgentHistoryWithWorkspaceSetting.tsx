import { useState } from 'react'
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import {
  chatHistoryDeletionUpdates,
  type WorkspaceChatHistorySettings
} from '../../../../../shared/settings/workspace-chat-history-settings'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../ui/dialog'
import { SettingsSwitchRow } from '../SettingsFormControls'

type HistoryKey = 'deleteOrcaChatsWithWorkspace' | 'deleteAgentTranscriptsWithWorkspace'

export function getDeleteOrcaChatsTitle(t: Translate = translate): string {
  return t(
    'components.settings.agents.deleteHistoryWithWorkspace.orcaTitle',
    'Delete Orca chats when a workspace is deleted'
  )
}

export function getDeleteOrcaChatsDescription(t: Translate = translate): string {
  return t(
    'components.settings.agents.deleteHistoryWithWorkspace.orcaDescription',
    "Orca's own chats of a deleted workspace are removed to free disk space. Workspaces on SSH or another computer keep theirs."
  )
}

export function getDeleteCliHistoryTitle(t: Translate = translate): string {
  return t(
    'components.settings.agents.deleteHistoryWithWorkspace.cliTitle',
    'Delete Claude Code and Codex history when a workspace is deleted'
  )
}

export function getDeleteCliHistoryDescription(t: Translate = translate): string {
  return t(
    'components.settings.agents.deleteHistoryWithWorkspace.cliDescription',
    'Claude Code and Codex chats that ran in exactly that workspace folder are removed. Workspaces on SSH or another computer keep theirs.'
  )
}

function HistorySwitch({
  settings,
  updateSettings,
  settingKey,
  title,
  description,
  confirmTitle,
  confirmDescription
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
  settingKey: HistoryKey
  title: string
  description: string
  confirmTitle: string
  confirmDescription: string
}): React.JSX.Element {
  const t = useTranslate()
  const [confirming, setConfirming] = useState(false)
  const current: WorkspaceChatHistorySettings = settings
  const enabled = current[settingKey] === true
  const write = (value: boolean): void => {
    void updateSettings(chatHistoryDeletionUpdates(current, { [settingKey]: value }))
  }
  return (
    <>
      <SettingsSwitchRow
        label={title}
        description={description}
        checked={enabled}
        // Turning it on deletes history, so it asks first.
        onChange={() => (enabled ? write(false) : setConfirming(true))}
        ariaLabel={title}
      />
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent surface="security">
          <DialogHeader>
            <DialogTitle>{confirmTitle}</DialogTitle>
            <DialogDescription>{confirmDescription}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              {t('components.settings.agents.deleteHistoryWithWorkspace.cancel', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirming(false)
                write(true)
              }}
            >
              {t('components.settings.agents.deleteHistoryWithWorkspace.turnOn', 'Turn on')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Upstream 1.4.309's two switches. Ours deletes when a workspace is deleted, not from earlier ones. */
export function DeleteAgentHistoryWithWorkspaceSetting({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <HistorySwitch
        settings={settings}
        updateSettings={updateSettings}
        settingKey="deleteOrcaChatsWithWorkspace"
        title={getDeleteOrcaChatsTitle(t)}
        description={getDeleteOrcaChatsDescription(t)}
        confirmTitle={t(
          'components.settings.agents.deleteHistoryWithWorkspace.orcaConfirmTitle',
          'Delete Orca chats with deleted workspaces?'
        )}
        confirmDescription={t(
          'components.settings.agents.deleteHistoryWithWorkspace.orcaConfirmDescription',
          "From now on, deleting a workspace also deletes Orca's chats from it. Chats of workspaces you delete before turning this on are kept. Deleted chats can't be recovered."
        )}
      />
      <HistorySwitch
        settings={settings}
        updateSettings={updateSettings}
        settingKey="deleteAgentTranscriptsWithWorkspace"
        title={getDeleteCliHistoryTitle(t)}
        description={getDeleteCliHistoryDescription(t)}
        confirmTitle={t(
          'components.settings.agents.deleteHistoryWithWorkspace.cliConfirmTitle',
          'Delete Claude Code and Codex history with deleted workspaces?'
        )}
        confirmDescription={t(
          'components.settings.agents.deleteHistoryWithWorkspace.cliConfirmDescription',
          "From now on, deleting a workspace also deletes the Claude Code and Codex chats that ran in its folder. Chats of workspaces you delete before turning this on are kept. Deleted chats can't be recovered."
        )}
      />
    </>
  )
}

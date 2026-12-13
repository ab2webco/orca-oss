// ORCA-1718 stand-in: sends through our components/editor/ReviewNotesSendMenuContent.tsx; add-to-chat drafts into our running terminal agents or a new one.
import React, { useMemo } from 'react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { ReviewNotesSendMenuContent as OurReviewNotesSendMenuContent } from '@/components/editor/ReviewNotesSendMenuContent'
import { QuickLaunchAgentMenuItems } from '@/components/tab-bar/QuickLaunchButton'
import { AgentIcon } from '@/lib/agent-catalog'
import { formatAgentTypeLabel, agentTypeToIconAgent } from '@/lib/agent-status'
import {
  deriveNotesSendAgentTargets,
  type NotesSendAgentTarget
} from '@/lib/notes-send-agent-targets'
import { selectLivePtyIdsForWorktree } from '@/components/sidebar/worktree-card-status-inputs'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { focusTerminalTabSurface } from '@/lib/focus-terminal-tab-surface'
import { activeAgentNotesSendFailureMessage } from '@/lib/agent-session/messaging/terminal/active-agent-note-send-result'
import { addQuoteToAgent } from '@/components/native-chat/selection-quotes/native-chat-workspace-selection'
import { useTranslate } from '@/i18n/use-translate'
import {
  launchSourceSchema,
  type LaunchSource as OurLaunchSource
} from '../../../../../shared/telemetry-events'
import type { LaunchSource } from '../../../../../shared/telemetry/schemas/telemetry-property-schemas'

type ReviewNotesSendMenuContentProps = {
  worktreeId: string
  groupId: string
  prompt: string
  /** 'add-to-chat' puts the prompt where the picked or new agent takes input, never sending it. */
  mode?: 'send' | 'add-to-chat'
  promptDelivery?: 'auto-submit' | 'draft' | 'submit-after-ready'
  launchSource?: LaunchSource
  canSendPrompt?: () => boolean
  onPromptDelivered?: () => void
  /** Given each send's own result the moment its prompt is handed to an agent. */
  onPromptHandedOff?: (delivered: Promise<unknown>) => void
}

// Upstream's launch sources are a superset of ours; the ones we do not know report as unknown.
function ourLaunchSource(source: LaunchSource): OurLaunchSource {
  const parsed = launchSourceSchema.safeParse(source)
  return parsed.success ? parsed.data : 'unknown'
}

export function ReviewNotesSendMenuContent({
  mode = 'send',
  launchSource = 'notes_send',
  ...props
}: ReviewNotesSendMenuContentProps): React.JSX.Element {
  if (mode === 'add-to-chat') {
    return <AddToChatTargets {...props} launchSource={ourLaunchSource(launchSource)} />
  }
  return (
    <OurReviewNotesSendMenuContent
      worktreeId={props.worktreeId}
      groupId={props.groupId}
      prompt={props.prompt}
      promptDelivery={props.promptDelivery}
      launchSource={ourLaunchSource(launchSource)}
      onPromptDelivered={props.onPromptDelivered}
    />
  )
}

function useTerminalAgentTargets(worktreeId: string): NotesSendAgentTarget[] {
  const agentStatusByPaneKey = useAppStore((s) => s.agentStatusByPaneKey)
  const tabsByWorktree = useAppStore((s) => s.tabsByWorktree)
  const terminalLayoutsByTabId = useAppStore((s) => s.terminalLayoutsByTabId)
  const ptyIdsByTabId = useAppStore(useShallow((s) => selectLivePtyIdsForWorktree(s, worktreeId)))
  const runtimePaneTitlesByTabId = useAppStore((s) => s.runtimePaneTitlesByTabId)
  const agentStatusEpoch = useAppStore((s) => s.agentStatusEpoch)
  return useMemo(() => {
    // Stale-boundary timers bump this epoch without replacing the status map.
    void agentStatusEpoch
    return deriveNotesSendAgentTargets(
      {
        agentStatusByPaneKey,
        tabsByWorktree,
        terminalLayoutsByTabId,
        ptyIdsByTabId,
        runtimePaneTitlesByTabId
      },
      worktreeId
    )
  }, [
    agentStatusEpoch,
    agentStatusByPaneKey,
    tabsByWorktree,
    terminalLayoutsByTabId,
    ptyIdsByTabId,
    runtimePaneTitlesByTabId,
    worktreeId
  ])
}

function AddToChatTargets({
  worktreeId,
  groupId,
  prompt,
  launchSource
}: Pick<ReviewNotesSendMenuContentProps, 'worktreeId' | 'groupId' | 'prompt'> & {
  launchSource: OurLaunchSource
}): React.JSX.Element {
  const t = useTranslate()
  const hasPrompt = prompt.trim().length > 0
  const targets = useTerminalAgentTargets(worktreeId)
  const addToTarget = (target: NotesSendAgentTarget): void => {
    const messageTarget = { kind: 'terminal' as const, tabId: target.tabId, leafId: target.leafId }
    void addQuoteToAgent(worktreeId, messageTarget, prompt).then((result) => {
      if (result.status !== 'sent') {
        toast.info(
          activeAgentNotesSendFailureMessage(result.status, {
            explicitTarget: true,
            subject: 'selection'
          })
        )
      }
    })
  }
  return (
    <>
      <DropdownMenuLabel>
        {t('components.native-chat.addSelectionToChat', 'Add to chat')}
      </DropdownMenuLabel>
      {targets.map((target) => {
        const typeLabel = formatAgentTypeLabel(target.agentType)
        const tabTitle = target.tabTitle.trim()
        return (
          <DropdownMenuItem
            key={target.paneKey}
            disabled={!hasPrompt || target.status !== 'eligible'}
            onSelect={() => addToTarget(target)}
            title={target.status === 'disabled' ? target.disabledReason : undefined}
            className="min-w-[240px] gap-2 rounded-[7px] px-2 py-1.5 text-[12px] leading-5 font-medium"
          >
            <AgentIcon agent={agentTypeToIconAgent(target.agentType)} size={14} />
            <span className="grid max-w-[300px] min-w-0 flex-1 text-left">
              <span className="truncate">{typeLabel}</span>
              {tabTitle ? (
                <span className="truncate text-[11px] font-normal text-muted-foreground">
                  {tabTitle}
                </span>
              ) : null}
            </span>
          </DropdownMenuItem>
        )
      })}
      <DropdownMenuSeparator />
      <DropdownMenuLabel>
        {t('auto.components.editor.ReviewNotesSendMenuContent.a49800405b', 'New agent')}
      </DropdownMenuLabel>
      <QuickLaunchAgentMenuItems
        worktreeId={worktreeId}
        groupId={groupId}
        onFocusTerminal={focusTerminalTabSurface}
        prompt={prompt}
        promptDelivery="draft"
        launchSource={launchSource}
      />
    </>
  )
}

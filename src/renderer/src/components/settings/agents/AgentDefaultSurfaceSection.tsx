import { useEffect, useId, useState, type JSX, type ReactNode } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import type { AgentDefaultSurface } from '../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import {
  agentDefaultSurfaceUpdates,
  resolveAgentDefaultSurface
} from '../../../../../shared/agent-default-surface'
import { useAppStore } from '@/store'
import { getAgentLabel } from '@/lib/agent-catalog'
import { getIntlLocale, translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/utils'
import {
  ChatSurfacePreview,
  TerminalSurfacePreview
} from '../../agent/launch-settings/AgentDefaultSurfacePreviews'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { agentsKeepingOwnSurface, followDefaultSurfaceUpdates } from './agent-opens-as'
import { revealInstalledAgentChoice } from './installed-agent-choice-reveal'

export const AGENT_DEFAULT_SURFACE_SECTION_ID = 'agents-default-surface'

type UpdateSettings = (updates: Partial<GlobalSettings>) => void | Promise<void>

function SurfaceTile({
  name,
  checked,
  pending,
  title,
  description,
  preview,
  onSelect
}: {
  name: string
  checked: boolean
  pending: boolean
  title: string
  description: string
  preview: ReactNode
  onSelect: () => void
}): JSX.Element {
  return (
    <label
      className={cn(
        'block min-w-0 cursor-pointer rounded-xl border p-2.5 pb-3.5 transition-[border-color,box-shadow,background-color] duration-150 motion-reduce:transition-none has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[3px] has-[:focus-visible]:outline-ring',
        pending && 'cursor-wait opacity-60',
        checked
          ? 'border-foreground bg-card shadow-[0_0_0_1px_var(--foreground),0_4px_14px_rgb(0_0_0/0.08)]'
          : 'group border-foreground/15 bg-card/60 hover:border-foreground/40 hover:bg-card'
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        disabled={pending}
        onChange={onSelect}
        className="sr-only"
      />
      <div aria-hidden className="h-[292px] rounded-lg bg-muted/70 p-3">
        {preview}
      </div>
      <div className="mt-3 flex items-center gap-2 px-1">
        <span
          className={cn(
            'flex size-[18px] shrink-0 items-center justify-center rounded-full border',
            checked
              ? 'border-foreground bg-foreground text-background'
              : 'border-foreground/30 group-hover:border-foreground'
          )}
        >
          {checked ? <Check className="size-3" strokeWidth={3} /> : null}
        </span>
        <span className="text-[15px] font-semibold">{title}</span>
      </div>
      <p className="mt-0.5 pr-1 pl-[34px] text-[12.5px] leading-[18px] text-muted-foreground">
        {description}
      </p>
    </label>
  )
}

/** After the default changes, names the agents whose own row keeps the other surface. */
function showKeptSurfaceNotice(
  id: string,
  surface: AgentDefaultSurface,
  updateSettings: UpdateSettings
): void {
  const latest = useAppStore.getState().settings
  if (!latest || resolveAgentDefaultSurface(latest) !== surface) {
    return
  }
  const kept = agentsKeepingOwnSurface(latest, surface)
  if (kept.length === 0) {
    toast.dismiss(id)
    return
  }
  const values = {
    agents: new Intl.ListFormat(getIntlLocale(), { type: 'conjunction' }).format(
      kept.map((agent) => getAgentLabel(agent))
    ),
    count: kept.length
  }
  const chat = surface === 'chat'
  toast.success(
    chat
      ? translate('settings.agents.defaultSurfaceNowChat', 'Agents now open as chats')
      : translate('settings.agents.defaultSurfaceNowTerminal', 'Agents now open in the terminal'),
    {
      id,
      description: chat
        ? translate(
            'settings.agents.defaultSurfaceKeptTerminal',
            '{{agents}} stay in the terminal, as you set.',
            { ...values, defaultValue_one: '{{agents}} stays in the terminal, as you set.' }
          )
        : translate(
            'settings.agents.defaultSurfaceKeptChat',
            '{{agents}} stay as chats, as you set.',
            {
              ...values,
              defaultValue_one: '{{agents}} stays as a chat, as you set.'
            }
          ),
      action: {
        label: chat
          ? translate('settings.agents.defaultSurfaceSetAllChat', 'Set all to Chat')
          : translate('settings.agents.defaultSurfaceSetAllTerminal', 'Set all to Terminal'),
        onClick: () => {
          const now = useAppStore.getState().settings
          if (now && resolveAgentDefaultSurface(now) === surface) {
            void updateSettings(followDefaultSurfaceUpdates(now, kept))
          }
        }
      }
    }
  )
}

/** Settings > Agents' Open agents as: Chat or Terminal for new agents; each Installed row can differ. */
export function AgentDefaultSurfaceSection({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: UpdateSettings
}): JSX.Element {
  const t = useTranslate()
  const name = useId()
  const noticeId = useId()
  const [pending, setPending] = useState(false)
  // The notice belongs to this page, so leaving Settings dismisses it.
  useEffect(() => () => void toast.dismiss(noticeId), [noticeId])
  const surface = resolveAgentDefaultSurface(settings)
  const title = t('settings.agents.defaultSurfaceTitle', 'Open agents as')
  const choose = (next: AgentDefaultSurface): void => {
    setPending(true)
    void Promise.resolve(updateSettings(agentDefaultSurfaceUpdates(next)))
      .then(() => showKeptSurfaceNotice(noticeId, next, updateSettings))
      .catch(() =>
        toast.error(
          t('settings.agents.localSaveFailed', 'Agent settings could not be saved. Try again.')
        )
      )
      .finally(() => setPending(false))
  }
  return (
    <div id={AGENT_DEFAULT_SURFACE_SECTION_ID} className="@container scroll-mt-8">
      <SettingsGroup
        title={title}
        description={t(
          'settings.agents.defaultSurfaceDescription',
          'The default for agents on this computer.'
        )}
        bodyClassName="py-4"
      >
        <div
          role="radiogroup"
          aria-label={title}
          aria-busy={pending}
          className="grid gap-3.5 @2xl:grid-cols-2"
        >
          <SurfaceTile
            name={name}
            pending={pending}
            checked={surface === 'chat'}
            title={t('settings.agents.defaultOpensAsChat', 'Chat')}
            description={t(
              'settings.agents.defaultSurfaceChatDescription',
              'Rich messages, visuals and images.'
            )}
            preview={<ChatSurfacePreview />}
            onSelect={() => choose('chat')}
          />
          <SurfaceTile
            name={name}
            pending={pending}
            checked={surface === 'terminal'}
            title={t('settings.agents.defaultSurfaceTerminal', 'Terminal')}
            description={t(
              'settings.agents.defaultSurfaceTerminalDescription',
              'Each agent’s own CLI.'
            )}
            preview={<TerminalSurfacePreview settings={settings} />}
            onSelect={() => choose('terminal')}
          />
        </div>
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={revealInstalledAgentChoice}
            className="inline-flex items-center gap-0.5 rounded-sm text-[13px] font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t('settings.agents.defaultSurfacePerAgent', 'Choose per agent')}
            <ChevronRight className="size-3.5" />
          </button>
        </div>
      </SettingsGroup>
    </div>
  )
}

import { useId } from 'react'
import { Sparkles, Terminal } from 'lucide-react'
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import type { TuiAgent } from '../../../../../shared/tui-agent'
import { isTuiAgent } from '../../../../../shared/tui-agent-config'
import { isTuiAgentEnabled } from '../../../../../shared/tui-agent-selection'
import { AgentIcon, type AgentCatalogEntry } from '@/lib/agent-catalog'
import { useTranslate } from '@/i18n/use-translate'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue
} from '../../ui/select'

const AUTO_VALUE = 'auto'
const BLANK_VALUE = 'blank'

export function defaultAgentToSelectValue(value: GlobalSettings['defaultTuiAgent'] | undefined) {
  return value === 'blank' ? BLANK_VALUE : value && isTuiAgent(value) ? value : AUTO_VALUE
}

export function selectValueToDefaultAgent(value: string): GlobalSettings['defaultTuiAgent'] {
  if (value === BLANK_VALUE) {
    return 'blank'
  }
  return isTuiAgent(value) ? value : null
}

/** Enabled installed agents, plus a saved default that is not installed here so the menu can still show it. */
export function defaultAgentSelectOptions({
  installed,
  disabledTuiAgents,
  savedDefault,
  catalog
}: {
  installed: readonly AgentCatalogEntry[]
  disabledTuiAgents?: readonly TuiAgent[] | null
  savedDefault: GlobalSettings['defaultTuiAgent'] | undefined
  catalog: readonly AgentCatalogEntry[]
}): AgentCatalogEntry[] {
  const enabled = installed.filter((agent) => isTuiAgentEnabled(agent.id, disabledTuiAgents))
  if (
    !savedDefault ||
    savedDefault === 'blank' ||
    enabled.some((agent) => agent.id === savedDefault)
  ) {
    return enabled
  }
  const saved = catalog.find((agent) => agent.id === savedDefault)
  return saved ? [...enabled, saved] : enabled
}

function OptionLabel({ icon, label }: { icon: React.ReactNode; label: string }): React.JSX.Element {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="inline-flex size-4 shrink-0 items-center justify-center [&_svg]:text-current">
        {icon}
      </span>
      <span className="truncate">{label}</span>
    </span>
  )
}

/** Upstream 1.4.309's Default agent menu: Auto, Blank Terminal, then the installed agents. */
export function DefaultAgentSetting({
  value,
  loading = false,
  options,
  description,
  onChange
}: {
  value: GlobalSettings['defaultTuiAgent'] | undefined
  loading?: boolean
  options: readonly AgentCatalogEntry[]
  description?: React.ReactNode
  onChange: (agent: GlobalSettings['defaultTuiAgent']) => void
}): React.JSX.Element {
  const t = useTranslate()
  const labelId = useId()
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 id={labelId} className="text-sm font-semibold">
          {t('settings.agents.defaultAgentTitle', 'Default agent')}
        </h3>
        <Select
          value={loading ? '' : defaultAgentToSelectValue(value)}
          disabled={loading}
          onValueChange={(next) => onChange(selectValueToDefaultAgent(next))}
        >
          <SelectTrigger size="sm" aria-labelledby={labelId} className="w-52 max-w-full">
            {loading ? <span className="h-4" /> : <SelectValue />}
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value={AUTO_VALUE}>
              <OptionLabel
                icon={<Sparkles className="size-3.5" />}
                label={t('settings.agents.defaultAgentAuto', 'Auto')}
              />
            </SelectItem>
            <SelectItem value={BLANK_VALUE}>
              <OptionLabel
                icon={<Terminal className="size-3.5" />}
                label={t('auto.components.agent.AgentCombobox.986f946354', 'Blank Terminal')}
              />
            </SelectItem>
            {options.length > 0 ? <SelectSeparator /> : null}
            {options.map((agent) => (
              <SelectItem key={agent.id} value={agent.id}>
                <OptionLabel icon={<AgentIcon agent={agent.id} size={14} />} label={agent.label} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
    </div>
  )
}

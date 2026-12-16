import { useState } from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import type { TuiAgent } from '../../../../../shared/tui-agent'
import { AgentIcon } from '@/lib/agent-catalog'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Button } from '../../ui/button'
import { SettingsBadge, SettingsSegmentedControl } from '../SettingsFormControls'
import {
  AgentSessionSourceHomeInput,
  type AgentSessionSourceHomeControl
} from '../codex-session-source-home-control'
import { stringifyAgentDefaultEnvDraft } from '../agent-default-env-draft'
import {
  AgentCommandOverrideInput,
  AgentDefaultArgsInput,
  AgentDefaultEnvInput
} from './AgentLaunchOverrideInputs'
import { AgentAvailabilityControl } from './AgentAvailabilityControl'

type AgentRowProps = {
  agentId: TuiAgent
  label: string
  homepageUrl: string
  defaultCmd: string
  defaultArgs: string
  defaultEnv: Record<string, string>
  isDetected: boolean
  /** Set for agents that run in-process on this runtime: replaces the command line and the install link. */
  inProcessNote?: string
  isEnabled: boolean
  /** Chat | CLI for agents that can open as a chat; absent for the rest. */
  opensAs?: { value: 'chat' | 'cli'; onChange: (value: 'chat' | 'cli') => void }
  cmdOverride: string | undefined
  argsOverride: string
  envOverride: Record<string, string>
  onSetEnabled: (enabled: boolean) => void
  onSaveOverride: (value: string) => void
  onSaveArgs: (value: string) => void
  onSaveEnv: (value: Record<string, string>) => void
  /** Codex-only: current runtime scope label + persisted history-source override. */
  sessionSourceHome?: AgentSessionSourceHomeControl
}

export function AgentRow({
  agentId,
  label,
  homepageUrl,
  defaultCmd,
  defaultArgs,
  defaultEnv,
  isDetected,
  inProcessNote,
  isEnabled,
  opensAs,
  cmdOverride,
  argsOverride,
  envOverride,
  onSetEnabled,
  onSaveOverride,
  onSaveArgs,
  onSaveEnv,
  sessionSourceHome
}: AgentRowProps): React.JSX.Element {
  const envSummary = stringifyAgentDefaultEnvDraft(envOverride)
  const defaultEnvSummary = stringifyAgentDefaultEnvDraft(defaultEnv)
  const showOpensAs = isDetected && isEnabled && Boolean(opensAs)
  const [cmdOpen, setCmdOpen] = useState(
    Boolean(cmdOverride) || argsOverride !== defaultArgs || envSummary !== defaultEnvSummary
  )

  // Why: the line truncates, and an uninstalled row has no expand to read it in full.
  const commandLine = [cmdOverride ?? defaultCmd, argsOverride, envSummary]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={cn('@container/agent-row py-3', !isDetected && 'opacity-70')}
      data-agent-row={agentId}
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border/50 bg-background/50">
          <AgentIcon agent={agentId} size={16} />
        </div>

        <div className="min-w-0 flex-1 @min-[42rem]/agent-row:min-w-[12rem]">
          <div className="flex items-center gap-2" data-agent-row-name>
            <span className="text-sm font-medium leading-none">{label}</span>
            {!isEnabled && (
              <SettingsBadge tone="muted">
                {translate('auto.components.settings.AgentsPane.8dc0192e48', 'Disabled')}
              </SettingsBadge>
            )}
          </div>
          {inProcessNote ? (
            <div className="mt-1 text-[11px] text-muted-foreground">{inProcessNote}</div>
          ) : (
            <div
              className="mt-1 truncate font-mono text-[11px] text-muted-foreground"
              title={commandLine}
            >
              {cmdOverride ? (
                <span>
                  <span className="text-muted-foreground/60 line-through">{defaultCmd}</span>
                  <span className="ml-1.5 text-foreground/80">{cmdOverride}</span>
                </span>
              ) : (
                defaultCmd
              )}
              {argsOverride && <span className="ml-1.5 text-foreground/70">{argsOverride}</span>}
              {envSummary && <span className="ml-1.5 text-foreground/60">{envSummary}</span>}
            </div>
          )}
        </div>

        {/* Why the row's width, not the viewport's: beside the settings sidebar a row can be too narrow
            for the grid at any window width, and es's labels widen it. */}
        <div
          className={cn(
            'ml-auto grid max-w-full shrink-0 items-center gap-1.5 @max-[42rem]/agent-row:ml-0 @max-[42rem]/agent-row:flex @max-[42rem]/agent-row:basis-full @max-[42rem]/agent-row:flex-wrap',
            isDetected
              ? 'grid-cols-[max-content_minmax(6.5rem,max-content)_1.75rem_1.75rem]'
              : 'grid-cols-[max-content_1.75rem_1.75rem]'
          )}
        >
          {/* Why the cap off its own line: the toggle's options wrap in place, never an icon alone. */}
          <div
            data-agent-row-availability=""
            className={cn(
              'flex',
              showOpensAs
                ? '@max-[42rem]/agent-row:basis-full'
                : '@max-[42rem]/agent-row:min-w-0 @max-[42rem]/agent-row:max-w-[calc(100%-4.25rem)]'
            )}
          >
            <AgentAvailabilityControl
              label={label}
              isEnabled={isEnabled}
              onSetEnabled={onSetEnabled}
            />
          </div>

          {/* Upstream 1.4.309's per-agent choice; the default agent moved to New agents. The
              placeholder hides when wrapping, or its gap pushes the chevron onto its own line. */}
          {showOpensAs && opensAs ? (
            <div
              data-agent-opens-as={agentId}
              className="flex @max-[42rem]/agent-row:min-w-0 @max-[42rem]/agent-row:max-w-[calc(100%-4.25rem)]"
            >
              <SettingsSegmentedControl<'chat' | 'cli'>
                value={opensAs.value}
                onChange={opensAs.onChange}
                ariaLabel={translate('settings.agents.defaultOpensAs', 'Open {{value0}} as', {
                  value0: label
                })}
                size="sm"
                options={[
                  { value: 'chat', label: translate('settings.agents.defaultOpensAsChat', 'Chat') },
                  { value: 'cli', label: translate('settings.agents.defaultOpensAsCli', 'CLI') }
                ]}
              />
            </div>
          ) : isDetected ? (
            <span aria-hidden className="@max-[42rem]/agent-row:hidden" />
          ) : null}

          <a
            href={homepageUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={
              isDetected || inProcessNote
                ? translate('auto.components.settings.AgentsPane.fe4d630c94', 'Docs')
                : translate('auto.components.settings.AgentsPane.f95b5c79b8', 'Install')
            }
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
          >
            <ExternalLink className="size-3.5" />
          </a>

          <div className="flex size-7 items-center justify-center">
            {isDetected && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                data-agent-row-command
                onClick={() => setCmdOpen((prev) => !prev)}
                aria-label={
                  cmdOpen
                    ? translate(
                        'auto.components.settings.AgentsPane.cea7d97be1',
                        'Collapse command override'
                      )
                    : translate(
                        'auto.components.settings.AgentsPane.dc4a2ffdc0',
                        'Expand command override'
                      )
                }
                className="size-7 text-muted-foreground hover:text-foreground"
              >
                <ChevronDown
                  className={cn('size-3.5 transition-transform', cmdOpen && 'rotate-180')}
                />
              </Button>
            )}
          </div>
        </div>
      </div>

      {isDetected && cmdOpen && (
        <div className="mt-3 pl-10">
          {/* Why: key by the persisted seed so settings changes reset the draft during reconciliation, not in a follow-up effect commit. */}
          <AgentCommandOverrideInput
            key={cmdOverride ?? defaultCmd}
            defaultCmd={defaultCmd}
            cmdOverride={cmdOverride}
            onSaveOverride={onSaveOverride}
          />
          <div className="mt-2">
            <AgentDefaultArgsInput
              key={`${agentId}:${argsOverride}`}
              defaultArgs={defaultArgs}
              argsOverride={argsOverride}
              onSaveArgs={onSaveArgs}
            />
          </div>
          {(defaultEnvSummary || envSummary) && (
            <div className="mt-2">
              <AgentDefaultEnvInput
                key={`${agentId}:${envSummary}`}
                defaultEnv={defaultEnv}
                envOverride={envOverride}
                onSaveEnv={onSaveEnv}
              />
            </div>
          )}
          {sessionSourceHome && (
            <div className="mt-2">
              <AgentSessionSourceHomeInput
                key={`${agentId}:${sessionSourceHome.runtimeLabel}:${sessionSourceHome.value}`}
                runtimeLabel={sessionSourceHome.runtimeLabel}
                value={sessionSourceHome.value}
                onSave={sessionSourceHome.onSave}
              />
            </div>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">
            {translate(
              'auto.components.settings.AgentsPane.f9f127d664',
              'Override the binary path or name, and edit the default launch arguments or environment for this agent.'
            )}
          </p>
        </div>
      )}
    </div>
  )
}

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../shared/constants'
import type { GlobalSettings } from '../../../../shared/global-settings-types'
import type { TuiAgent } from '../../../../shared/tui-agent'
import { setRendererUiLanguage } from '@/i18n/i18n'
import en from '@/i18n/locales/en.json'
import es from '@/i18n/locales/es.json'
import { AgentsPane } from './AgentsPane'
import { resolveClaudeAgentTeamsHint } from './ClaudeAgentTeamsAvailabilityHint'
import { TooltipProvider } from '../ui/tooltip'

const detected = vi.hoisted(() => ({ ids: ['claude'] as TuiAgent[] | null }))

vi.mock('@/hooks/useDetectedAgents', () => ({
  useDetectedAgents: () => ({
    detectedIds: detected.ids,
    isLoading: false,
    detectionFailed: false,
    isRefreshing: false,
    refresh: vi.fn()
  })
}))

// Why: the panel style preview paints a canvas from the live document, which a static render has not.
vi.mock('./GamePanelStylePreview', () => ({ GamePanelStylePreview: () => null }))

const copy = en.auto.components.settings.ClaudeAgentTeamsAvailabilityHint

function renderPane(settings: Partial<GlobalSettings>): string {
  return renderToStaticMarkup(
    React.createElement(
      TooltipProvider,
      null,
      React.createElement(AgentsPane, {
        settings: { ...getDefaultSettings('/home/test'), ...settings },
        updateSettings: vi.fn()
      })
    )
  )
}

describe('Settings > Agents: why Claude Agent Teams is missing (ORCA-698)', () => {
  afterEach(async () => {
    detected.ids = ['claude']
    await setRendererUiLanguage('en')
  })

  it('says the old-settings import turned it off, under its row', () => {
    detected.ids = ['claude', 'claude-agent-teams']
    const html = renderPane({
      disabledTuiAgents: ['claude-agent-teams'],
      claudeAgentTeamsDisabledByImport: true
    })

    expect(html).toContain('data-claude-agent-teams-hint="turned-off-by-import"')
    expect(html).toContain(copy.turnedOffByImport)
  })

  it('stays quiet when the user turned it off themselves', () => {
    detected.ids = ['claude', 'claude-agent-teams']
    const html = renderPane({ disabledTuiAgents: ['claude-agent-teams'] })

    expect(html).not.toContain('data-claude-agent-teams-hint')
  })

  it('says Claude Code is missing when neither claude nor Agent Teams is detected', () => {
    detected.ids = ['codex']
    const html = renderPane({})

    expect(html).toContain('data-claude-agent-teams-hint="needs-claude"')
    expect(html).toContain(copy.needsClaude)
  })

  it('shows nothing once Agent Teams is detected and on', () => {
    detected.ids = ['claude', 'claude-agent-teams']

    expect(renderPane({})).not.toContain('data-claude-agent-teams-hint')
  })

  it('renders the hint in Spanish', async () => {
    await setRendererUiLanguage('es')
    detected.ids = ['codex']
    const html = renderPane({})
    const spanish = es.auto.components.settings.ClaudeAgentTeamsAvailabilityHint

    expect(spanish.needsClaude).not.toBe(copy.needsClaude)
    expect(spanish.turnedOffByImport).not.toBe(copy.turnedOffByImport)
    expect(html).toContain(spanish.needsClaude)
  })
})

describe('resolveClaudeAgentTeamsHint', () => {
  const base = {
    detectedIds: new Set<string>(['codex']),
    disabledAgents: [] as TuiAgent[],
    disabledByImport: undefined,
    runtime: null
  }

  it('waits for detection to finish', () => {
    expect(resolveClaudeAgentTeamsHint({ ...base, detectedIds: null })).toBeNull()
  })

  it('stays out of Windows and WSL, where Agent Teams runs in-process', () => {
    expect(resolveClaudeAgentTeamsHint({ ...base, runtime: 'win32' })).toBeNull()
    expect(resolveClaudeAgentTeamsHint({ ...base, runtime: 'wsl' })).toBeNull()
  })

  it('names the import first, since turning it on is one click away', () => {
    expect(
      resolveClaudeAgentTeamsHint({
        ...base,
        disabledAgents: ['claude-agent-teams'],
        disabledByImport: true
      })
    ).toBe('turned-off-by-import')
  })

  it('ignores a stale import record once the user turned it back on', () => {
    expect(
      resolveClaudeAgentTeamsHint({
        ...base,
        detectedIds: new Set(['claude', 'claude-agent-teams']),
        disabledByImport: true
      })
    ).toBeNull()
  })

  it('does not blame Claude Code when claude is detected', () => {
    expect(resolveClaudeAgentTeamsHint({ ...base, detectedIds: new Set(['claude']) })).toBeNull()
  })
})

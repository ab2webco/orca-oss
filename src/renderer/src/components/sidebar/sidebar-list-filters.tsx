import React, { useEffect, useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useNow } from '@/components/dashboard/useNow'
import {
  TEAM_SIDEBAR_PROJECT_CHIPS,
  type TeamSidebarProjectChip
} from '../../../../shared/team-sidebar-project-prefs'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import { useTeamSidebarLeads } from '@/components/team-sidebar/use-team-sidebar-leads'
import { useTeamSidebarProjectRows } from '@/components/team-sidebar/use-team-sidebar-projects'
import { teamSidebarChipCounts } from '@/components/team-sidebar/team-sidebar-project-list'
import {
  updateTeamSidebarProjectPrefs,
  useTeamSidebarProjectPrefs
} from '@/components/team-sidebar/team-sidebar-project-prefs-store'
import {
  TeamSidebarHostChip,
  TeamSidebarHostFilter,
  teamSidebarHostOptions
} from '@/components/team-sidebar/team-sidebar-host-filter'
import { sidebarListScopeRepoIds } from './sidebar-list-scope'
import { useSidebarListScopeStore } from './sidebar-list-scope-store'

const CHIP_LABEL: Record<TeamSidebarProjectChip, [string, string]> = {
  all: ['teamSidebar.projects.chip.all', 'All'],
  active: ['teamSidebar.projects.chip.active', 'Active'],
  lead: ['teamSidebar.projects.chip.lead', 'With lead'],
  recent: ['teamSidebar.projects.chip.recent', 'Recent']
}

// SidebarFilter's pill, with the rail's on-state fill.
const CHIP =
  'flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
const CHIP_ON =
  'bg-worktree-sidebar-foreground/10 text-foreground hover:bg-worktree-sidebar-foreground/10'

const setQuery = (query: string): void => useSidebarListScopeStore.setState({ query })

function ChipTitle(chip: TeamSidebarProjectChip, amount: number): string {
  return translate('teamSidebar.projects.chipTitle', '{{chip}}: {{amount}}', {
    chip: translate(CHIP_LABEL[chip][0], CHIP_LABEL[chip][1]),
    amount:
      amount === 1
        ? translate('teamSidebar.projects.countOne', '1 project')
        : translate('teamSidebar.projects.countMany', '{{count}} projects', { count: amount })
  })
}

/** The search field the icon opens; Esc, or leaving it empty, folds it back into the icon. */
function SearchField({
  query,
  onClose
}: {
  query: string
  onClose: () => void
}): React.JSX.Element {
  const label = translate('teamSidebar.projects.search', 'Search projects')
  return (
    <div className="relative flex min-w-0 flex-1 items-center">
      <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        autoFocus
        value={query}
        data-sidebar-list-search=""
        aria-label={label}
        placeholder={label}
        className="h-6 border-worktree-sidebar-border bg-background pl-7 pr-6 text-xs md:text-xs"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            // Why stop: Esc here closes the search, never the sidebar or a dialog behind it.
            event.stopPropagation()
            setQuery('')
            onClose()
          }
        }}
        onBlur={() => {
          if (query.trim() === '') {
            setQuery('')
            onClose()
          }
        }}
      />
      {query ? (
        <button
          type="button"
          aria-label={translate('teamSidebar.projects.clearSearch', 'Clear search')}
          // Why on pointer-down: the field's blur would fold it before the click landed.
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            setQuery('')
            onClose()
          }}
          className="absolute right-1 grid size-4 place-items-center rounded-sm text-muted-foreground hover:text-foreground"
        >
          <X className="size-3" />
        </button>
      ) : null}
    </div>
  )
}

/**
 * The one list's filters under its heading: Projects' chips, then a search icon and a host icon that
 * narrow the same list of projects and workspaces (ORCA-1783, after the owner's preview review).
 */
export function SidebarListFilters(): React.JSX.Element | null {
  // Why: the sidebar is a memo boundary; the chips must relabel on a language switch.
  useTranslation()
  const leads = useTeamSidebarLeads()
  const { rows } = useTeamSidebarProjectRows(leads)
  const prefs = useTeamSidebarProjectPrefs()
  const query = useSidebarListScopeStore((s) => s.query)
  const [searching, setSearching] = useState(query !== '')
  const repos = useAppStore((s) => s.repos)
  const now = useNow(30_000)
  const hostOptions = useMemo(() => teamSidebarHostOptions(rows), [rows])
  // Why: a saved host that holds no project now reads as All hosts, never as an empty list.
  const hostId = hostOptions.some((one) => one.hostId === prefs.hostId) ? prefs.hostId : null
  const chipCounts = useMemo(() => teamSidebarChipCounts(rows, hostId, now), [hostId, now, rows])
  const scopeKey = useMemo(() => {
    const hosts = new Map(repos.map((repo) => [repo.id, getRepoExecutionHostId(repo)]))
    const kept = sidebarListScopeRepoIds(
      rows,
      { chip: prefs.chip, hostId, query },
      (id) => hosts.get(id),
      now
    )
    return kept === null ? null : JSON.stringify(kept)
  }, [hostId, now, prefs.chip, query, repos, rows])
  // Why keyed on content: the project rows change on every live tick, the kept repos rarely.
  useEffect(() => {
    useSidebarListScopeStore.setState({
      repoIds: scopeKey === null ? null : (JSON.parse(scopeKey) as string[])
    })
  }, [scopeKey])
  useEffect(() => () => useSidebarListScopeStore.setState({ repoIds: null }), [])
  if (rows.length === 0) {
    return null
  }
  const chosenHost = hostOptions.find((one) => one.hostId === hostId) ?? null
  const setHost = (next: string | null): void =>
    updateTeamSidebarProjectPrefs((before) => ({ ...before, hostId: next }))
  const searchLabel = translate('teamSidebar.projects.search', 'Search projects')
  return (
    // Why px-2: the chips' words line up with the heading's title, the icons with its icons.
    <div data-sidebar-list-filters="" className="flex min-w-0 items-start gap-1 px-2 pb-1.5">
      {searching ? (
        <SearchField query={query} onClose={() => setSearching(false)} />
      ) : (
        <div className="flex min-h-6 min-w-0 flex-1 flex-wrap items-center gap-0.5">
          <div
            className="flex flex-wrap items-center gap-0.5"
            role="radiogroup"
            aria-label={translate('teamSidebar.projects.chips', 'Show projects')}
          >
            {TEAM_SIDEBAR_PROJECT_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                role="radio"
                aria-checked={prefs.chip === chip}
                data-team-sidebar-project-chip={chip}
                title={ChipTitle(chip, chipCounts[chip])}
                onClick={() => updateTeamSidebarProjectPrefs((before) => ({ ...before, chip }))}
                className={cn(CHIP, prefs.chip === chip && CHIP_ON)}
              >
                {translate(CHIP_LABEL[chip][0], CHIP_LABEL[chip][1])}
              </button>
            ))}
          </div>
          {chosenHost ? (
            <TeamSidebarHostChip
              label={chosenHost.label}
              className={cn(CHIP, CHIP_ON, 'h-auto min-h-5')}
              onClear={() => setHost(null)}
            />
          ) : null}
        </div>
      )}
      {searching ? null : (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={searchLabel}
              data-sidebar-list-search-open=""
              className="shrink-0 text-muted-foreground"
              onClick={() => setSearching(true)}
            >
              <Search className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {searchLabel}
          </TooltipContent>
        </Tooltip>
      )}
      <TeamSidebarHostFilter hostId={hostId} options={hostOptions} onChange={setHost} />
    </div>
  )
}

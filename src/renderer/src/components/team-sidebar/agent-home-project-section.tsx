import { CalendarClock, FolderOpen } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { AgentHomeNote, AgentHomeSection } from './agent-home-parts'
import { ROW_BUTTON } from './team-sidebar-sections'
import { useAgentProjectAutomations } from './use-agent-project-automations'

/** The agent's project and that project's automations: automations belong to a project, not to an agent. */
export function AgentProjectSection({
  project
}: {
  project: { repoId: string; name: string } | null
}) {
  const setRightSidebarTab = useAppStore((s) => s.setRightSidebarTab)
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)
  const automations = useAgentProjectAutomations(project?.repoId ?? null)
  return (
    <>
      <AgentHomeSection id="project" title={translate('teamSidebar.agent.project', 'Project')}>
        {project ? (
          <button
            type="button"
            data-agent-home-project={project.repoId}
            onClick={() => setRightSidebarTab('explorer')}
            className={`${ROW_BUTTON} flex h-7 items-center gap-2 text-[12.5px]`}
          >
            <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate font-medium text-foreground">{project.name}</span>
          </button>
        ) : (
          <AgentHomeNote>
            {translate(
              'teamSidebar.agent.projectUnknown',
              "This window does not hold this agent's project."
            )}
          </AgentHomeNote>
        )}
      </AgentHomeSection>
      <AgentHomeSection
        id="automations"
        title={translate('teamSidebar.agent.automations', "Project's automations")}
      >
        {automations.kind === 'ready' && automations.automations.length > 0 ? (
          automations.automations.map((one) => (
            <button
              key={one.id}
              type="button"
              onClick={openAutomationsPage}
              className={`${ROW_BUTTON} flex h-7 items-center gap-2 text-[12.5px]`}
            >
              <CalendarClock className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate text-foreground">{one.name}</span>
            </button>
          ))
        ) : (
          <div
            data-agent-home-empty="automations"
            className="flex items-center justify-between gap-2"
          >
            <AgentHomeNote>
              {automations.kind === 'loading'
                ? translate('teamSidebar.agent.automationsLoading', 'Reading…')
                : automations.kind === 'unavailable'
                  ? translate(
                      'teamSidebar.agent.automationsUnavailable',
                      "This project's automations cannot be read here."
                    )
                  : translate('teamSidebar.agent.automationsEmpty', 'None yet')}
            </AgentHomeNote>
            {automations.kind === 'ready' ? (
              <Button size="xs" variant="outline" onClick={openAutomationsPage}>
                {translate('teamSidebar.agent.automationsOpen', 'Automations')}
              </Button>
            ) : null}
          </div>
        )}
      </AgentHomeSection>
    </>
  )
}

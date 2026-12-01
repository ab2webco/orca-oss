import { isSeq } from 'yaml'
import { editOrcaYaml, type OrcaYamlEdit } from './orca-yaml-edit'
import type { OrchestratorGameAction } from './orchestrator-game-actions'
import { isSameGameAction } from './orchestrator-game-machine-actions'

/** orca.yaml's text with only `orchestratorGame.actions` replaced. */
export function withOrcaYamlGameActions(
  text: string,
  actions: OrchestratorGameAction[]
): OrcaYamlEdit {
  return editOrcaYaml(text, ['orchestratorGame'], (document) => {
    if (actions.length === 0) {
      document.deleteIn(['orchestratorGame', 'actions'])
      return
    }
    const was = document.getIn(['orchestratorGame', 'actions'])
    const kept = isSeq(was) ? was.items : []
    // Why reuse a node: an action left as it was keeps its own comments and flow style.
    const items = actions.map(
      (action) =>
        kept.find((node) =>
          isSameGameAction((node as { toJSON?: () => unknown }).toJSON?.(), action)
        ) ?? document.createNode(action)
    )
    document.setIn(['orchestratorGame', 'actions'], document.createNode(items))
  })
}

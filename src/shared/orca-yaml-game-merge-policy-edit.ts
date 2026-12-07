import { isMap } from 'yaml'
import { editOrcaYaml, type OrcaYamlEdit } from './orca-yaml-edit'
import type { GameMergePolicy } from './orchestrator-game-merge-policy'

const AT = ['orchestratorGame', 'orchestrator', 'mergePolicy'] as const
const KEYS = ['approver', 'ownerWaits', 'overLines', 'autoReview'] as const

/** orca.yaml's text with only `orchestratorGame.orchestrator.mergePolicy` set, or removed with null. */
export function withOrcaYamlGameMergePolicy(
  text: string,
  policy: GameMergePolicy | null
): OrcaYamlEdit {
  return editOrcaYaml(text, AT.slice(0, 2), (document) => {
    if (policy === null) {
      document.deleteIn(AT)
      // Why: removing the only key must not leave an empty `orchestrator: {}` behind.
      for (const parent of [AT.slice(0, 2), AT.slice(0, 1)]) {
        const node = document.getIn(parent)
        if (isMap(node) && node.items.length === 0) {
          document.deleteIn(parent)
        }
      }
      return
    }
    if (!isMap(document.getIn(AT))) {
      document.setIn(AT, document.createNode({}))
    }
    // Why key by key: a comment beside a key the person did not change stays where it was.
    for (const key of KEYS) {
      const value = policy[key]
      if (value === undefined) {
        document.deleteIn([...AT, key])
      } else if (document.getIn([...AT, key]) !== value) {
        document.setIn([...AT, key], value)
      }
    }
  })
}

/** orca.yaml's text with `orchestratorGame.secondReview: true`, or without the key when off (ORCA-1615). */
export function withOrcaYamlGameSecondReview(text: string, on: boolean): OrcaYamlEdit {
  return editOrcaYaml(text, ['orchestratorGame'], (document) => {
    if (on) {
      document.setIn(['orchestratorGame', 'secondReview'], true)
      return
    }
    document.deleteIn(['orchestratorGame', 'secondReview'])
    const node = document.getIn(['orchestratorGame'])
    if (isMap(node) && node.items.length === 0) {
      document.deleteIn(['orchestratorGame'])
    }
  })
}

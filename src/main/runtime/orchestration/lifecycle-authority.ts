import type { OrchestrationDb } from './db'
import type { MessageRow } from './types'
import { parsePaneKey } from '../../../shared/stable-pane-id'

// Why: the tab half can change on pane break-out, while opaque legacy keys
// have no safe equivalence beyond exact equality.
function isSamePane(assigneePaneKey: string, senderPaneKey: string): boolean {
  if (assigneePaneKey === senderPaneKey) {
    return true
  }
  const assigneeLeaf = parsePaneKey(assigneePaneKey)?.leafId
  const senderLeaf = parsePaneKey(senderPaneKey)?.leafId
  return Boolean(assigneeLeaf && senderLeaf && assigneeLeaf === senderLeaf)
}

export function hasLifecycleAuthority(
  dispatch: { assignee_handle: string | null; assignee_pane_key: string | null },
  msg: MessageRow
): boolean {
  if (dispatch.assignee_pane_key) {
    return Boolean(
      msg.sender_pane_key && isSamePane(dispatch.assignee_pane_key, msg.sender_pane_key)
    )
  }
  // Why: rows created before pane identity existed can only use the exact
  // handle recorded at dispatch; payload knowledge alone is not authority.
  return dispatch.assignee_handle === msg.from_handle
}

// Why (ORCA-1540): importFederatedRelayItem already settled or refused a paired-host member's
// report, and its home Dispatch has no local pane, so a later read must not judge it again.
// Never settles anything itself, so a claimed `dispatch:` handle gains no authority from it.
export function isFederatedRelayImport(
  db: Pick<OrchestrationDb, 'getFederatedDispatch'>,
  dispatchId: string,
  msg: MessageRow
): boolean {
  return (
    msg.from_handle === `dispatch:${dispatchId}` &&
    !msg.sender_pane_key &&
    db.getFederatedDispatch(dispatchId) !== undefined
  )
}

export function buildLifecycleAuthorityRejectionReason(
  dispatchId: string,
  dispatch: { assignee_handle: string | null; assignee_pane_key: string | null },
  msg: MessageRow
): string {
  return (
    `dispatch ${dispatchId} expected handle ${dispatch.assignee_handle ?? '<unknown>'}, ` +
    `pane ${dispatch.assignee_pane_key ?? '<legacy>'}; received handle ${msg.from_handle}, ` +
    `pane ${msg.sender_pane_key ?? '<missing>'}`
  )
}

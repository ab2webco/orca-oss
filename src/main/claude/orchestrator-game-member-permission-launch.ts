import {
  carriesMemberPermission,
  type GameMemberPermissionGrant
} from '../../shared/orchestrator-game-member-permission'

const permissionError = (reason: string): Error =>
  new Error(
    `This member's --permission cannot be applied: ${reason}. Launch it with --permission default.`
  )

// Why throw: a launch the deny-list did not reach would push and merge while the lead reads no-push.
export function assertMemberPermissionCarried(
  permission: GameMemberPermissionGrant | undefined,
  launch: { agent: string; command: string | undefined }
): void {
  if (permission === undefined) {
    return
  }
  if (launch.agent !== 'claude') {
    throw permissionError(`Orca cannot deny a ${launch.agent} member's tools yet`)
  }
  if (!carriesMemberPermission(launch.command)) {
    throw permissionError('its launch command does not carry the deny-list')
  }
}

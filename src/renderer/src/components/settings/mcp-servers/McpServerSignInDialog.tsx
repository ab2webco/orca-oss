// ORCA-1718 stand-in: "Sign in with Orca" shows only for a server the host marks as Orca-signed
// (`orca.signsIn`), which our backend never reports, so this dialog never opens on our build.
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type McpSignInServer = { id: string; name: string; detail: string }

export function McpServerSignInDialog(_props: {
  target: RuntimeClientTarget
  hostName: string
  server: McpSignInServer | null
  onClose: () => void
}): null {
  return null
}

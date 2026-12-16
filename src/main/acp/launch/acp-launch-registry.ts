// Ours at upstream's path: this build launches no ACP chats yet (the chat port, ORCA-1718), so no
// agent has an ACP launch spec and each CLI is looked up by its own command name.

export type AcpLaunchSpec = {
  agent: string
  command: string
  ignoreAgentCommandSetting?: boolean
  versionArgs?: readonly string[]
  env?: Record<string, string>
  installDirectories: (input: { env: Record<string, string>; homePath: string }) => string[]
}

export function acpLaunchSpecFor(_agent: string): AcpLaunchSpec | null {
  return null
}

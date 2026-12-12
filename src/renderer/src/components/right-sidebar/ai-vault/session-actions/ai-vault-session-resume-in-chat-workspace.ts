// ORCA-1718 stand-in: History rows offer no resume into a new chat or CLI on our build.
export function resolveAiVaultHistoryRowResume(_args: Readonly<Record<string, unknown>>): {
  resumeState: null
  resumeInChat: null
} {
  return { resumeState: null, resumeInChat: null }
}

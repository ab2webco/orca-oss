// ORCA-1718 stand-in: the remote operation kinds upstream's editor git slice names.
export type RemoteOpKind =
  | 'push'
  | 'force_push'
  | 'pull'
  | 'sync'
  | 'fetch'
  | 'fast_forward'
  | 'publish'
  | 'rebase'

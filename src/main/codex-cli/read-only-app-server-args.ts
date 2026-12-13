// Why `never`: codex-cli 0.177.1 dropped `untrusted` (it exits 2 with "possible values: on-request,
// never"), and every earlier CLI also takes `never`; with the read-only sandbox it escalates nothing.
export const CODEX_READ_ONLY_APP_SERVER_ARGS = [
  '-s',
  'read-only',
  '-a',
  'never',
  'app-server'
] as const

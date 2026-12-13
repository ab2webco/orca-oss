// Ours at upstream's path (ORCA-1728): the verbatim Codex files read only these errors from it;
// upstream's one-shot session runs on @orca/process-host, which this repo does not carry.
export {
  CodexAppServerUnsupportedError,
  CodexAppServerTimeoutError,
  isCodexAppServerUnsupportedError,
  isCodexMethodNotFoundError
} from './codex-app-server-request-error'

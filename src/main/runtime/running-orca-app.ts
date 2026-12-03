import { app } from 'electron'
import type { RunningOrcaApp } from './claude-agent-teams-shim-env'

/** This process's own build, for resolving the Orca CLI its panes must call back into. */
export function runningOrcaApp(): RunningOrcaApp {
  return {
    isPackaged: app.isPackaged,
    userDataPath: app.getPath('userData'),
    resourcesPath: process.resourcesPath ?? null
  }
}

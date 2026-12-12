// ORCA-1718 stand-in: upstream's add-refusal copy, without the host-row status module our build lacks.
import { translate } from '@/i18n/i18n'
import {
  WSL_HOST_ADD_REFUSAL_COPY as ADD,
  WSL_LIST_DISTROS_COMMAND,
  wslSetVersion2Command,
  type WslHostAddRefusalCode,
  type WslHostCopyParams
} from '../../../../../../shared/remote-runtime/wsl-hosts/wsl-host-failure-copy'

type Values = { text: (name: string) => string | null }

function distroCopy(
  key: string,
  english: string,
  extra: (distro: string) => Record<string, string> = () => ({})
): (values: Values) => string | null {
  return ({ text }) => {
    const distro = text('distro')
    return distro === null ? null : translate(key, english, { distro, ...extra(distro) })
  }
}

// null = required params missing; the caller shows the host's English text.
const ADD_COPY: Record<WslHostAddRefusalCode, (values: Values) => string | null> = {
  turnedOff: () =>
    translate(
      'auto.components.sidebar.wslHostRowStatus.turnedOffInServers',
      'WSL hosts are turned off in Settings → Remote Orca servers'
    ),
  newWorkPaused: () =>
    translate(
      'auto.components.sidebar.wslHostRowStatus.paused',
      'WSL hosts are paused in this build. Your saved hosts and their projects keep working; adding hosts and moving projects onto them is paused.'
    ),
  serverFilesMissing: () =>
    translate(
      'auto.components.sidebar.wslHostRowStatus.serverFilesMissing',
      'This build of Orca can’t run WSL hosts (server files missing).'
    ),
  alreadyAdded: distroCopy('sidebar.wslHosts.addErrors.alreadyAdded', ADD.alreadyAdded),
  distroStopped: distroCopy('sidebar.wslHosts.addErrors.distroStopped', ADD.distroStopped),
  distroUnverifiable: distroCopy(
    'sidebar.wslHosts.addErrors.distroUnverifiable',
    ADD.distroUnverifiable
  ),
  wsl1: distroCopy('sidebar.wslHosts.addErrors.wsl1', ADD.wsl1, (distro) => ({
    command: wslSetVersion2Command(distro)
  })),
  notRegistered: distroCopy('sidebar.wslHosts.addErrors.notRegistered', ADD.notRegistered, () => ({
    command: WSL_LIST_DISTROS_COMMAND
  })),
  sshManaged: ({ text }) => {
    const distro = text('distro')
    const server = text('server')
    return distro === null || server === null
      ? null
      : translate('sidebar.wslHosts.addErrors.sshManaged', ADD.sshManaged, { distro, server })
  }
}

function isAddCode(code: unknown): code is WslHostAddRefusalCode {
  return typeof code === 'string' && Object.hasOwn(ADD_COPY, code)
}

/** Unknown codes (newer main) and uncoded refusals (verbatim errors) show main's English. */
export function wslHostAddRefusalMessage(refusal: {
  message: string
  errorCode?: string
  errorParams?: WslHostCopyParams
}): string {
  if (!isAddCode(refusal.errorCode)) {
    return refusal.message
  }
  const params = refusal.errorParams
  const values: Values = {
    text: (name) => (typeof params?.[name] === 'string' ? params[name] : null)
  }
  return ADD_COPY[refusal.errorCode](values) ?? refusal.message
}

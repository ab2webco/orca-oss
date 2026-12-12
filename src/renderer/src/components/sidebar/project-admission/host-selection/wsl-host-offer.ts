// ORCA-1718 stand-in: our build has no WSL hosts, so the WSL host offer gate never opens.
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { isWslHostsSettingOn } from '../../../../../../shared/remote-runtime/wsl-hosts/wsl-hosts-setting'

export type WslHostOfferGate = {
  /** WSL hosts can take new work here: Windows (or its e2e fake), gate open, server files shipped. */
  gateOpen: boolean
  /** The WSL hosts switch is on. */
  settingOn: boolean
  dismissed: boolean
}

// Upstream's AppState fields are optional here because our store has no WSL host slice.
export function readWslHostOfferGate(state: {
  wslHostsAcceptNewWork?: boolean
  wslHostServerFiles?: string
  settings: Pick<GlobalSettings, 'experimentalWslHosts' | 'wslHostOfferDismissed'> | null
}): WslHostOfferGate {
  return {
    gateOpen: false,
    settingOn: isWslHostsSettingOn(state.settings),
    dismissed: state.settings?.wslHostOfferDismissed === true
  }
}

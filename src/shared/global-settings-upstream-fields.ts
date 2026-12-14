import type { GlobalSettings as UpstreamGlobalSettings } from './settings/global-settings-types'

/** Our settings plus every upstream v1.4.304 setting we do not define, which its copied code reads. */
export type WithUpstreamGlobalSettings<Own> = Own & Omit<UpstreamGlobalSettings, keyof Own>

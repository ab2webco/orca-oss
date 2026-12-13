export type PluginChangeEvent = {
  /** True only when declarative contribution catalogs were reconciled. */
  contentPacksChanged: boolean
  /** Upstream's required-plugin failures; this build installs no required plugins, so main never sets it. */
  requiredPluginFailuresChanged?: boolean
}

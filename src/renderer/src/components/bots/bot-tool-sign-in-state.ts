// ORCA-1718 stand-in: our build tracks no tool sign-ins; a sign-in page still opens as upstream opens it.
/** A sign-in page, like the connectors' setup: the default browser, where the owner's accounts are. */
export function openBotToolSignInPage(url: string): void {
  void window.api.shell.openUrl(url)
}

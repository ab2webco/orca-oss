// ORCA-1718 stand-in: the one MCP wording helper upstream's chat tray uses.
export function urlHost(detail: string): string {
  try {
    return new URL(detail).host
  } catch {
    return detail
  }
}

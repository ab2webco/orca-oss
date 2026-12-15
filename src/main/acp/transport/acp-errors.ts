// Ours at upstream's path (ORCA-1728): the JSON-RPC error upstream's verbatim MCP form
// elicitation throws for a reply it cannot accept.
export class AcpRpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown
  ) {
    super(message)
    this.name = 'AcpRpcError'
  }
}

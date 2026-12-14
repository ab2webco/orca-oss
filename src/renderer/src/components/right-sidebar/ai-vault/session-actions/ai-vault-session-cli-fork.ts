// ORCA-1718 stand-in: our hosts have no second-writer refusal to translate, so the IPC message is shown as is.
import { compactIpcErrorMessage } from '@/runtime/errors/ipc-error'

export function describeAiVaultCliForkFailure(message: string): string {
  return compactIpcErrorMessage(message) ?? message
}

type LegacyWorkerRendererRecoveryOptions = {
  firstWindowStartupServicesReady: Promise<void>
  managedWslCliStartupBarrierReady: Promise<void>
  localPtyProviderStartupReady: Promise<void>
  reconcile: () => Promise<unknown> | undefined
  onDeferredRecoveryError: (error: unknown) => void
}

// Why: overlapping passes supersede each other's controller inventory, so the older one throws terminal_liveness_unavailable (ORCA-740).
let recoveryPassQueue: Promise<unknown> = Promise.resolve()

function runRecoveryPass(reconcile: () => Promise<unknown> | undefined): Promise<unknown> {
  const pass = recoveryPassQueue.then(() => reconcile())
  recoveryPassQueue = pass.catch(() => undefined)
  return pass
}

export async function recoverLegacyWorkerTerminalsForRendererStartup(
  options: LegacyWorkerRendererRecoveryOptions
): Promise<void> {
  const providerStartupResult = options.localPtyProviderStartupReady.then(
    () => ({ ok: true as const }),
    (error: unknown) => ({ ok: false as const, error })
  )
  await Promise.all([
    options.firstWindowStartupServicesReady,
    options.managedWslCliStartupBarrierReady
  ])
  void providerStartupResult
    .then(async (result) => {
      if (!result.ok) {
        throw result.error
      }
      await runRecoveryPass(options.reconcile)
    })
    .catch(options.onDeferredRecoveryError)
  try {
    await runRecoveryPass(options.reconcile)
  } catch (error) {
    options.onDeferredRecoveryError(error)
  }
}

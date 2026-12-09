import { AsyncLocalStorage } from 'node:async_hooks'

const abortSignal = new AsyncLocalStorage<AbortSignal>()

/** Runs `fn` so every Plane request inside it stops starting once `signal` aborts. */
export function runWithPlaneAbortSignal<T>(signal: AbortSignal | undefined, fn: () => T): T {
  return signal ? abortSignal.run(signal, fn) : fn()
}

// Why a context and not a parameter: a list walks five layers of fan-out down to one request.
export const currentPlaneAbortSignal = (): AbortSignal | undefined => abortSignal.getStore()

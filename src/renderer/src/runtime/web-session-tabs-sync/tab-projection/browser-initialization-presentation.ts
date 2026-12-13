// ORCA-1718 stand-in: upstream's presentation types only; our build mirrors no host browser initialization.
export type BrowserInitializationDelivery = {
  environmentId: string
  pairingRevision: number | undefined
  live: boolean
  publishedPresentationCount: number
}
export type BrowserInitializationPresentation = {
  disposition: 'pending' | 'stopped' | 'unavailable'
  delivery: BrowserInitializationDelivery
  receivedFrame: number
}

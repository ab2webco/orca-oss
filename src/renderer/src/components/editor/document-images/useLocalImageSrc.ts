// ORCA-1718 stand-in: reads images through our runtime file client into one small blob cache; upstream's cache, queue and decode modules are not ported.
import { useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react'
import { resolveImageAbsolutePath } from '@/components/editor/markdown-preview-links'
import { readRuntimeFilePreview } from '@/runtime/runtime-file-client'
import { readBrowserAttachmentFile } from '@/lib/files/drop/browser-attachment-files'
import type { LocalFileAccess } from '../../../../../shared/file-access/local-file-access'
import {
  getLocalImageCacheKey,
  getLocalImageSrcCacheKey,
  isExternalUrl,
  type LocalImageRuntimeContext
} from './local-image-src-path'

export { getLocalImageCacheKey }

export type LocalImageSrcStatus = 'loading' | 'ready' | 'failed'

const BLOB_URL_CACHE_MAX_SIZE = 100
const BLOB_URL_MAX_BYTES = 32 * 1024 * 1024
// Revoke late so an <img> still showing an old URL keeps painting while its reread lands.
const BLOB_URL_REVOCATION_GRACE_MS = 30_000

export const blobUrlCache = new Map<string, string>()
const inFlightBlobUrlLoads = new Map<string, Promise<string | null>>()
const pinCounts = new Map<string, number>()
const keyListeners = new Map<string, Set<() => void>>()
const cacheListeners = new Set<() => void>()
let cacheGeneration = 0

function revokeLater(url: string): void {
  setTimeout(() => URL.revokeObjectURL(url), BLOB_URL_REVOCATION_GRACE_MS)
}

function notifyKey(key: string): void {
  for (const listener of keyListeners.get(key) ?? []) {
    listener()
  }
}

function pruneCache(): void {
  for (const [key, url] of blobUrlCache) {
    if (blobUrlCache.size <= BLOB_URL_CACHE_MAX_SIZE) {
      return
    }
    if (!pinCounts.has(key)) {
      blobUrlCache.delete(key)
      revokeLater(url)
      notifyKey(key)
    }
  }
}

export function localImageBlobFits(_cacheKey: string, byteLength: number): boolean {
  return byteLength > 0 && byteLength <= BLOB_URL_MAX_BYTES
}

/** Cache a blob URL under `key`; false (and the URL revoked) when it is too large to keep. */
export function cacheLocalImageBlob(key: string, url: string, byteLength: number): boolean {
  if (!localImageBlobFits(key, byteLength)) {
    URL.revokeObjectURL(url)
    return false
  }
  const previous = blobUrlCache.get(key)
  blobUrlCache.delete(key)
  if (previous && previous !== url) {
    revokeLater(previous)
  }
  blobUrlCache.set(key, url)
  pruneCache()
  notifyKey(key)
  return blobUrlCache.get(key) === url
}

// Refocus rereads every image so a file replaced on disk shows its new bytes.
function invalidateImageCache(): void {
  const stale = Array.from(blobUrlCache.values())
  blobUrlCache.clear()
  inFlightBlobUrlLoads.clear()
  cacheGeneration += 1
  stale.forEach(revokeLater)
  cacheListeners.forEach((listener) => listener())
}

if (typeof window !== 'undefined') {
  window.addEventListener('focus', invalidateImageCache)
}

if (import.meta !== undefined && import.meta.hot) {
  import.meta.hot.dispose(() => window.removeEventListener('focus', invalidateImageCache))
}

function subscribeToInvalidation(listener: () => void): () => void {
  cacheListeners.add(listener)
  return () => cacheListeners.delete(listener)
}

function getCacheGeneration(): number {
  return cacheGeneration
}

function subscribeToKey(key: string, listener: () => void): () => void {
  const listeners = keyListeners.get(key) ?? new Set<() => void>()
  listeners.add(listener)
  keyListeners.set(key, listeners)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      keyListeners.delete(key)
    }
  }
}

function pin(key: string): () => void {
  pinCounts.set(key, (pinCounts.get(key) ?? 0) + 1)
  return () => {
    const next = (pinCounts.get(key) ?? 1) - 1
    if (next > 0) {
      pinCounts.set(key, next)
      return
    }
    pinCounts.delete(key)
    pruneCache()
  }
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const bytes = Uint8Array.from(atob(base64.replace(/\s/g, '')), (char) => char.charCodeAt(0))
  return new Blob([bytes], { type: mimeType })
}

function readImagePreview(
  absolutePath: string,
  connectionId: string | null | undefined,
  runtimeContext: LocalImageRuntimeContext | undefined
): Promise<{ content: string; isBinary: boolean; mimeType?: string }> {
  try {
    if (!runtimeContext) {
      return window.api.fs.readFile({
        filePath: absolutePath,
        connectionId: connectionId ?? undefined
      })
    }
    const { target, ...rest } = runtimeContext
    const activeRuntimeEnvironmentId = target.kind === 'environment' ? target.environmentId : null
    return readRuntimeFilePreview(
      {
        ...rest,
        settings: { activeRuntimeEnvironmentId },
        connectionId: runtimeContext.connectionId ?? connectionId ?? undefined
      },
      absolutePath
    )
  } catch (error) {
    return Promise.reject(error)
  }
}

/** Resolve local images through IPC/blob URLs and revalidate on refocus; external URLs pass through. */
export function useLocalImageSrc(
  rawSrc: string | undefined,
  filePath: string,
  connectionId?: string | null,
  runtimeContext?: LocalImageRuntimeContext | null,
  access?: LocalFileAccess,
  retryKey?: number
): string | undefined {
  return useLocalImageSrcResult(rawSrc, filePath, connectionId, runtimeContext, access, retryKey)
    .src
}

const noopSubscribe = (): (() => void) => () => {}

/** `useLocalImageSrc`, plus whether its source belongs to the current read. */
export function useLocalImageSrcResult(
  rawSrc: string | undefined,
  filePath: string,
  connectionId?: string | null,
  runtimeContext?: LocalImageRuntimeContext | null,
  access?: LocalFileAccess,
  retryKey?: number
): { src: string | undefined; status: LocalImageSrcStatus } {
  const generation = useSyncExternalStore(subscribeToInvalidation, getCacheGeneration)
  const externalSrc =
    rawSrc && runtimeContext !== null && isExternalUrl(rawSrc) ? rawSrc : undefined
  const cacheKey = getLocalImageSrcCacheKey(rawSrc, filePath, connectionId, runtimeContext, access)
  // The read (key and cache generation) that last came back empty.
  const [failedRead, setFailedRead] = useState<string | null>(null)
  const readImage = useEffectEvent((): Promise<string | null> => {
    if (rawSrc && readBrowserAttachmentFile(rawSrc)) {
      return loadLocalImageAbsolutePath(rawSrc)
    }
    const absolutePath = rawSrc ? resolveImageAbsolutePath(rawSrc, filePath) : null
    return absolutePath
      ? loadLocalImageAbsolutePath(absolutePath, connectionId, runtimeContext, access)
      : Promise.resolve(null)
  })

  useEffect(() => (cacheKey ? pin(cacheKey) : undefined), [cacheKey])

  useEffect(() => {
    if (externalSrc || !cacheKey || blobUrlCache.has(cacheKey)) {
      return
    }
    let cancelled = false
    const read = `${cacheKey}\0${generation}`
    const settle = (url: string | null): void => {
      if (!cancelled && !url && getCacheGeneration() === generation) {
        setFailedRead(read)
      }
    }
    readImage().then(settle, () => settle(null))
    return () => {
      cancelled = true
    }
  }, [cacheKey, externalSrc, generation, retryKey])

  const subscribeKey = useCallback(
    (listener: () => void) => (cacheKey ? subscribeToKey(cacheKey, listener) : () => {}),
    [cacheKey]
  )
  const cachedSrc = useSyncExternalStore(
    !externalSrc && cacheKey ? subscribeKey : noopSubscribe,
    () => (!externalSrc && cacheKey ? blobUrlCache.get(cacheKey) : undefined)
  )
  const status: LocalImageSrcStatus =
    externalSrc || cachedSrc
      ? 'ready'
      : !cacheKey || failedRead === `${cacheKey}\0${generation}`
        ? 'failed'
        : 'loading'
  return { src: externalSrc ?? cachedSrc, status }
}

export function loadLocalImageAbsolutePath(
  absolutePath: string,
  connectionId?: string | null,
  runtimeContext?: LocalImageRuntimeContext | null,
  access?: LocalFileAccess
): Promise<string | null> {
  if (runtimeContext === null) {
    return Promise.resolve(null)
  }
  const cacheKey = getLocalImageCacheKey(absolutePath, connectionId, runtimeContext, access)
  const cached = blobUrlCache.get(cacheKey)
  if (cached) {
    return Promise.resolve(cached)
  }
  const browserFile = readBrowserAttachmentFile(absolutePath)
  if (browserFile) {
    const url = URL.createObjectURL(browserFile)
    return Promise.resolve(cacheLocalImageBlob(cacheKey, url, browserFile.size) ? url : null)
  }
  const inFlight = inFlightBlobUrlLoads.get(cacheKey)
  if (inFlight) {
    return inFlight
  }
  const readGeneration = cacheGeneration
  const loadPromise = readImagePreview(absolutePath, connectionId, runtimeContext)
    .then((result) => {
      // Local image paths stay behind IPC authorization; never hand raw paths to Chromium.
      if (cacheGeneration !== readGeneration || !result.isBinary || !result.content) {
        return null
      }
      const blob = base64ToBlob(result.content, result.mimeType ?? 'image/png')
      const url = URL.createObjectURL(blob)
      return cacheLocalImageBlob(cacheKey, url, blob.size) ? url : null
    })
    .catch(() => null)
    .finally(() => {
      if (inFlightBlobUrlLoads.get(cacheKey) === loadPromise) {
        inFlightBlobUrlLoads.delete(cacheKey)
      }
    })
  inFlightBlobUrlLoads.set(cacheKey, loadPromise)
  return loadPromise
}

export function acquireLocalImageSrcLease(
  rawSrc: string | undefined,
  filePath: string,
  connectionId?: string | null,
  runtimeContext?: LocalImageRuntimeContext | null,
  access?: LocalFileAccess
): (() => void) | undefined {
  const key = getLocalImageSrcCacheKey(rawSrc, filePath, connectionId, runtimeContext, access)
  return key ? pin(key) : undefined
}

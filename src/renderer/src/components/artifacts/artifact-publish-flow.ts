import { toast } from 'sonner'
import type {
  ArtifactCloudOperation,
  ArtifactPublishResult,
  ArtifactWriteRequest
} from '../../../../shared/artifacts'
import {
  ARTIFACT_CLI_MAX_RPC_BYTES,
  artifactWriteRequestByteLength
} from '../../../../shared/artifacts'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/runtime-rpc-client'
import { useAppStore } from '@/store'

const LOCAL_RUNTIME = { kind: 'local' } as const

/** A request with a notice the sharer confirms before it is published (upstream's ported chat). */
export type PreparedArtifactRequest = { request: ArtifactWriteRequest; notice: string }

export type ArtifactPublishPreparationErrorCode =
  | 'empty'
  | 'too-large'
  | 'unreadable'
  | 'visual-unreadable'
  | 'unsupported'
  | 'binary'

export class ArtifactPublishPreparationError extends Error {
  constructor(readonly code: ArtifactPublishPreparationErrorCode) {
    super(code)
  }
}

export function validateArtifactPublishRequest(
  request: ArtifactWriteRequest
): ArtifactWriteRequest {
  if (!request.content) {
    throw new ArtifactPublishPreparationError('empty')
  }
  if (artifactWriteRequestByteLength(request) > ARTIFACT_CLI_MAX_RPC_BYTES) {
    throw new ArtifactPublishPreparationError('too-large')
  }
  return request
}

export type ArtifactRequestSource = () => Promise<ArtifactWriteRequest | PreparedArtifactRequest>

/** A request that carries a notice goes to `hold` for the sharer to confirm; without one it is not published. */
export async function publishArtifactFromSurface(
  createRequest: ArtifactRequestSource,
  hold?: (prepared: PreparedArtifactRequest) => void
): Promise<ArtifactPublishResult | null> {
  try {
    if (!(await ensureArtifactAccountConnected())) {
      return null
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const created = await createRequest()
      const request = validateArtifactPublishRequest(
        'notice' in created ? created.request : created
      )
      // A noticed request never goes out from here: the sharer confirms it, then it is sent as a plain request.
      if ('notice' in created) {
        hold?.({ request, notice: created.notice })
        return null
      }
      const result = await callRuntimeRpc<ArtifactCloudOperation<ArtifactPublishResult>>(
        LOCAL_RUNTIME,
        'artifacts.publish',
        request
      )
      if (result.status === 'ok') {
        showArtifactPublishedToast(result.value)
        return result.value
      }
      if (result.status === 'unconfigured') {
        toast.error(
          translate(
            'auto.components.artifacts.artifact-publish-flow.9a078a0c65',
            'Artifact sharing is unavailable'
          ),
          { description: result.message }
        )
        return null
      }
      if (attempt === 0 && (await reconnectArtifactAccount())) {
        continue
      }
      toast.error(
        translate(
          'auto.components.artifacts.artifact-publish-flow.bba20daa6d',
          'Sign in to Orca Lab and try again.'
        )
      )
      return null
    }
  } catch (error) {
    console.error('Failed to publish artifact:', error)
    toast.error(
      translate(
        'auto.components.artifacts.artifact-publish-flow.54b1805328',
        'Could not share artifact'
      ),
      error instanceof ArtifactPublishPreparationError
        ? { description: artifactPreparationErrorDescription(error.code) }
        : undefined
    )
  }
  return null
}

async function ensureArtifactAccountConnected(): Promise<boolean> {
  const state = useAppStore.getState()
  if (state.orcaProfileAuthStatus?.state === 'connected') {
    return true
  }
  return (await state.connectCurrentOrcaProfile())?.status === 'connected'
}

async function reconnectArtifactAccount(): Promise<boolean> {
  return (await useAppStore.getState().connectCurrentOrcaProfile())?.status === 'connected'
}

function showArtifactPublishedToast(result: ArtifactPublishResult): void {
  toast.success(
    result.change === 'created'
      ? translate('auto.components.artifacts.artifact-publish-flow.430019efd0', 'Artifact shared')
      : translate('auto.components.artifacts.artifact-publish-flow.2fc727c831', 'Artifact updated')
  )
}

function artifactPreparationErrorDescription(code: ArtifactPublishPreparationErrorCode): string {
  switch (code) {
    case 'empty':
      return translate(
        'auto.components.artifacts.artifact-publish-flow.fbb5018602',
        'This file is empty.'
      )
    case 'too-large':
      return translate(
        'auto.components.artifacts.artifact-publish-flow.6112db5a1c',
        'Artifacts shared from Orca Lab must be smaller than 800 KB.'
      )
    case 'unreadable':
      return translate(
        'auto.components.artifacts.artifact-publish-flow.e2ed5acd8c',
        "Orca Lab couldn't read this file. Open it from a workspace and try again."
      )
    case 'visual-unreadable':
      return translate(
        'auto.components.artifacts.artifact-publish-flow.visualUnreadable',
        "Couldn't read this visual to share it."
      )
    case 'unsupported':
      return translate(
        'auto.components.artifacts.artifact-publish-flow.6d475e9b25',
        'Only local HTML and Markdown files can be shared as artifacts.'
      )
    case 'binary':
      return translate(
        'auto.components.artifacts.artifact-publish-flow.29a406be09',
        'Artifacts must contain text.'
      )
  }
}

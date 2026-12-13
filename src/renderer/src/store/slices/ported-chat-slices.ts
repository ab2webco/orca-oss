import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import { createPortedChatStoreFieldsSlice } from './ported-chat-store-fields'
import { createPortedUpstreamStoreFieldsSlice } from './ported-upstream-store-fields'
import { createStructuredChatCompanionWritesSlice } from './agent-status/structured-sessions/structured-chat-companion-writes'
import { createStructuredChatSleptAtSlice } from './agent-status/structured-sessions/structured-chat-slept-at'
import { createStructuredSessionLaunchDirectorySlice } from './agent-status/structured-sessions/structured-session-launch-directories'
import { createTeammateViewSlice } from './teammate-view/teammate-view-slice'
import { createAgentCliUpdatesSlice } from './runtime-host-updates/agent-cli-updates'
import { createEphemeralVmLifecycleSlice } from './ephemeral-vm/ephemeral-vm-lifecycle'

// ORCA-1718: the store fields and copied slices upstream v1.4.304's ported chat reads, in one place
// so the app store and the test stores compose the same state.
export const createPortedChatSlices = (...a: Parameters<StateCreator<AppState>>) => ({
  ...createPortedChatStoreFieldsSlice(...a),
  ...createPortedUpstreamStoreFieldsSlice(...a),
  ...createStructuredChatCompanionWritesSlice(...a),
  ...createStructuredChatSleptAtSlice(...a),
  ...createStructuredSessionLaunchDirectorySlice(...a),
  ...createTeammateViewSlice(...a),
  ...createAgentCliUpdatesSlice(...a),
  ...createEphemeralVmLifecycleSlice(...a)
})

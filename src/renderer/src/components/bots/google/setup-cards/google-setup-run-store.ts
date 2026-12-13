// ORCA-1718 stand-in: our build has no bot Google setup to start.
import type { BotRef } from '@/lib/bot-hosts'

// Unreachable: only a listed bot's Google card starts one, which our build never has.
export async function startGoogleSetupInChat(
  _bot: BotRef,
  _from: 'add-connector' | 'settings' | 'chat',
  _options?: { newApp?: true }
): Promise<void> {
  throw new Error('Google setup is not available in this build.')
}

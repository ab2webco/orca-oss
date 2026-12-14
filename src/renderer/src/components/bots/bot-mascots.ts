// ORCA-1718 stand-in: our build ships no mascot pictures, so every mascot's URL is empty and its tile shows the initial.
import { BOT_MASCOT_IDS, type BotMascotId } from '../../../../shared/bot-avatar'

export const BOT_MASCOT_URLS = Object.fromEntries(BOT_MASCOT_IDS.map((id) => [id, ''])) as Record<
  BotMascotId,
  string
>

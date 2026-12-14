// ORCA-1718 stand-in: upstream's tile, without uploads, outfits' art or picture generation, none of which our build has.
import { cn } from '@/lib/class-names'
import type { Bot } from '../../../../shared/bot-types'
import type { BotOnHost } from '@/lib/bot-hosts'
import { botFallback } from '../../../../shared/bots/bot-avatar-fallback'
import { parseBotAvatar } from '../../../../shared/bot-avatar'
import { BOT_MASCOT_URLS } from './bot-mascots'

export type BotPictureSize = 'small' | 'large'

/** Resolved slice of an outfit sprite sheet ready to draw. */
export type BotOutfitSprite = {
  sheet: string
  sheetSize: readonly [number, number]
  rect: readonly [number, number, number, number]
}

/** An outfit's art as its own sprite slice over the picture, at x, y, width, height of the 128 px tile. */
export type BotOutfitArt = {
  sprite: BotOutfitSprite
  at: readonly [number, number, number, number]
}

function mascotSrc(avatar: string | null): string | null {
  const parsed = parseBotAvatar(avatar)
  return parsed?.kind === 'mascot' ? BOT_MASCOT_URLS[parsed.id] : null
}

/** The bot's mascot, else its emoji, else its initial. */
export function BotAvatar({
  bot,
  className,
  style
}: {
  bot: Pick<Bot, 'id' | 'name' | 'avatar' | 'avatarColor' | 'avatarOutfit'> & BotOnHost
  /** 'large' for a picture over about 48 px, so an outfit draws its large art. */
  size?: BotPictureSize
  className?: string
  style?: React.CSSProperties
}): React.JSX.Element {
  return (
    <BotAvatarTile
      src={mascotSrc(bot.avatar)}
      fallback={botFallback(bot)}
      className={className}
      style={style}
    />
  )
}

/** A bot on another computer, by the avatar its mail carried: its mascot or emoji, else its initial. */
export function CarriedBotAvatar({
  name,
  avatar,
  className
}: {
  name: string
  avatar: string | null
  className?: string
}): React.JSX.Element {
  return (
    <BotAvatarTile
      src={mascotSrc(avatar)}
      fallback={botFallback({ name, avatar })}
      className={className}
    />
  )
}

/** The tile itself; `outfit` draws over a picture. */
export function BotAvatarTile({
  src,
  fallback,
  outfit,
  className,
  style
}: {
  src: string | null
  fallback: React.ReactNode
  outfit?: BotOutfitArt | null
  className?: string
  style?: React.CSSProperties
  generating?: boolean
}): React.JSX.Element {
  return (
    <span
      aria-hidden
      style={style}
      className={cn(
        'relative flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted text-xs font-semibold text-foreground',
        src && 'border-0 bg-transparent',
        className
      )}
    >
      {src ? (
        <img src={src} alt="" draggable={false} className="size-full object-cover" />
      ) : (
        fallback
      )}
      {src && outfit ? <OutfitArt art={outfit} /> : null}
    </span>
  )
}

/** Draws one sprite slice from an outfit sheet filling its clipped parent box. */
function OutfitSprite({ sprite }: { sprite: BotOutfitSprite }): React.JSX.Element {
  const [sheetW, sheetH] = sprite.sheetSize
  const [sx, sy, sw, sh] = sprite.rect
  return (
    <img
      src={sprite.sheet}
      alt=""
      decoding="async"
      draggable={false}
      style={{
        width: `${(sheetW / sw) * 100}%`,
        height: `${(sheetH / sh) * 100}%`,
        transform: `translate(${-(sx / sheetW) * 100}%, ${-(sy / sheetH) * 100}%)`
      }}
      className="pointer-events-none block max-w-none"
    />
  )
}

// The art's place on the 128 px tile, as a share of the tile, so it fits any tile size.
function OutfitArt({ art }: { art: BotOutfitArt }): React.JSX.Element {
  const [x, y, width, height] = art.at.map((v) => `${(v / 128) * 100}%`)
  return (
    <span
      style={{ left: x, top: y, width, height }}
      className="pointer-events-none absolute overflow-hidden"
    >
      <OutfitSprite sprite={art.sprite} />
    </span>
  )
}

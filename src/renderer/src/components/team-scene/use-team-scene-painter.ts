import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  daylightAt,
  hourOf
} from '../../../../../resources/claude-plugins/orca-game/hooks/hd-daylight'
import type { GamePanelStyle } from '../../../../shared/orchestrator-game-panel'
import type { OrchestratorGameSceneExtension } from '../../../../shared/orchestrator-game-scene'
import {
  orchestratorGameSceneArtOf,
  type OrchestratorGameSceneArt,
  type OrchestratorGameSceneArtSource
} from '../../../../shared/orchestrator-game-scene-native'
import { loadTeamSceneArt } from './team-scene-art-load'
import { createImagePainter, type TeamSceneImageArt } from './team-scene-image-painter'
import { OFFICE_BACK_SEAT } from './team-scene-office-back'
import type { TeamScenePainter } from './team-scene-painter'
import { createPixelPainter } from './team-scene-pixel-painter'
import { teamScenePixelSceneOf } from './team-scene-pixel-scene'
import { teamSceneQuestArtOf, teamSceneQuestArtUrl } from './team-scene-quest-art'
import { useTeamSceneStatusColors } from './team-scene-status-colors'

const QUEST = 'quest'
// Why a quarter: hd's sky draws the hour in quarters, so a finer clock would only rebuild the painter.
const QUARTER_MS = 15 * 60_000
const CLOCK_CHECK_MS = 60_000

const quarterOf = (epochMs: number): number => Math.floor(epochMs / QUARTER_MS) * QUARTER_MS

/** The current quarter hour; every IANA offset is a whole number of quarters, so it is the zone's too. */
function useQuarterHour(): number {
  const [quarter, setQuarter] = useState(() => quarterOf(Date.now()))
  useEffect(() => {
    const timer = setInterval(() => setQuarter(quarterOf(Date.now())), CLOCK_CHECK_MS)
    return () => clearInterval(timer)
  }, [])
  return quarter
}

/** What the Team model carries as `scene`; a null id reads as Quest, as it does for Pixel. */
type TeamScenePainterScene = {
  id: string | null
  extensions: OrchestratorGameSceneExtension[]
  /** The project's chosen theme; absent, Pixel wears the theme of the day. */
  theme?: string
}

export type TeamScenePainterArgs = {
  style: GamePanelStyle
  scene: TeamScenePainterScene
  /** The project's zone, for Pixel's theme of the day and daylight. */
  timezone: string
}

/** The style drawn and where its art comes from: Orca's own for Figures and Office (ORCA-1296). */
export function teamSceneArtOf(args: {
  style: GamePanelStyle
  bundledArtFailed?: boolean
}): OrchestratorGameSceneArt {
  return orchestratorGameSceneArtOf({ style: args.style, bundledArtFailed: args.bundledArtFailed })
}

/** The style really drawn, where its art came from, and its painter; null only while art decodes. */
export type TeamSceneStage = {
  drawn: GamePanelStyle
  art: OrchestratorGameSceneArtSource
  painter: TeamScenePainter | null
  /** The project's hour Pixel's light is drawn for; null for an art style, which has no hour. */
  lightHour: number | null
  /** A fresh painter of the same art, for a building floor that draws apart from the stage's. */
  makePainter: () => TeamScenePainter | null
}

type ArtRequest = { key: string; load: () => Promise<TeamSceneImageArt> }

const artRequestOf = (style: 'figures' | 'office'): ArtRequest => ({
  key: `bundled|${style}`,
  load: () => loadTeamSceneArt(teamSceneQuestArtOf(style), teamSceneQuestArtUrl)
})

/** The stage for the panel's style; while the painter is null, hold `TEAM_SCENE_ART_HEIGHT`. */
export function useTeamScenePainter(args: TeamScenePainterArgs): TeamSceneStage {
  const { style, scene, timezone } = args
  const colors = useTeamSceneStatusColors()
  // Why by text: each poll hands a new `extensions` array, and a new painter drops the stage's caches.
  const sceneKey = JSON.stringify(scene)
  const [bundledFailed, setBundledFailed] = useState<GamePanelStyle | null>(null)
  const [loaded, setLoaded] = useState<{ key: string; art: TeamSceneImageArt } | null>(null)
  const art = teamSceneArtOf({ style, bundledArtFailed: bundledFailed === style })
  const artStyle = art.drawn === 'figures' || art.drawn === 'office' ? art.drawn : null

  const request = useMemo(() => (artStyle === null ? null : artRequestOf(artStyle)), [artStyle])

  useEffect(() => {
    if (request === null) {
      return
    }
    let current = true
    void request.load().then(
      (loadedArt) => {
        if (current) {
          setLoaded({ key: request.key, art: loadedArt })
        }
      },
      () => {
        if (current && artStyle !== null) {
          setBundledFailed(artStyle)
        }
      }
    )
    return () => {
      current = false
    }
  }, [request, artStyle])

  const nowMs = useQuarterHour()
  // Why null for art: only Pixel reads the hour, so a new quarter must not rebuild an image painter.
  const pixelScene = useMemo(() => {
    if (artStyle !== null) {
      return null
    }
    const { id, extensions, theme } = JSON.parse(sceneKey) as TeamScenePainterScene
    return {
      scene: teamScenePixelSceneOf({
        sceneId: id ?? QUEST,
        extensions: { scenes: extensions },
        nowMs,
        timezone,
        theme
      }),
      light: daylightAt(hourOf(nowMs, timezone))
    }
  }, [artStyle, sceneKey, timezone, nowMs])

  const image = request !== null && loaded?.key === request.key ? loaded.art : null
  // Why a maker: each floor of the building draws with its own painter, which keeps its own effects.
  const makePainter = useCallback((): TeamScenePainter | null => {
    if (pixelScene !== null) {
      return createPixelPainter({ ...pixelScene, colors })
    }
    const builds = artStyle === 'figures' ? 'castle' : 'office'
    const back = artStyle === 'office' ? OFFICE_BACK_SEAT : null
    return image ? createImagePainter({ art: image, colors, builds, back }) : null
  }, [artStyle, image, pixelScene, colors])
  const painter = useMemo(makePainter, [makePainter])
  const lightHour = pixelScene?.light.hour ?? null
  return { drawn: art.drawn, art: art.art, painter, lightHour, makePainter }
}

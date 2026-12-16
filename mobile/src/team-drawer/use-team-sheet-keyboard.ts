import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { Keyboard, Platform, type LayoutChangeEvent, type View } from 'react-native'
import type Animated from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { resolveBottomDrawerKeyboardInset } from '../components/bottom-drawer-keyboard-inset'
import { useKeyboardHeight } from '../components/use-keyboard-height'
import { focusedTextInput } from '../theme/dynamic-type-text'

/**
 * How far the open Team sheet raises its composer or dock above the keyboard (ORCA-1765). The sheet
 * is pinned to the screen's bottom edge, and an edge-to-edge window does not shrink for the keyboard.
 * Its composer and dock already pad by the bottom inset, hence the content-sized drawer's contract.
 */
export function useTeamSheetKeyboardLift(bottomInset: number, open: boolean): number {
  const keyboardHeight = useKeyboardHeight()
  if (!open) {
    return 0
  }
  return resolveBottomDrawerKeyboardInset({
    keyboardHeight,
    bottomInset,
    fillAvailable: false,
    platform: Platform.OS
  })
}

// Why a cast: React Native's TypeScript types omit getInnerViewRef, which its ScrollView has.
const innerViewOf = (scroll: Animated.ScrollView | null): View | null =>
  (scroll as unknown as { getInnerViewRef?: () => View | null } | null)?.getInnerViewRef?.() ?? null

/** Room kept between a focused box and the scroll view's edge, so its border and Send stay in view. */
const FIELD_MARGIN = 12

/**
 * Where the sheet must scroll so a box at `fieldY`..`fieldY + fieldHeight` of its content shows in
 * the `viewport` starting at `top`; null when it already does.
 */
function teamSheetRevealTopOf(
  top: number,
  viewport: number,
  fieldY: number,
  fieldHeight: number
): number | null {
  const below = fieldY + fieldHeight + FIELD_MARGIN - (top + viewport)
  if (below > 0) {
    // Why the min: a box taller than the view keeps its top, where the caret starts.
    return Math.max(0, Math.min(top + below, fieldY - FIELD_MARGIN))
  }
  if (fieldY - FIELD_MARGIN < top) {
    return Math.max(0, fieldY - FIELD_MARGIN)
  }
  return null
}

/**
 * The sheet's onLayout. While `anchorBottom`, a shorter or taller scroll view keeps the same post
 * at its bottom edge, as a chat does when the keyboard or a longer draft takes room. Then, and when
 * the keyboard shows, a focused box inside the sheet (a reply in a post, an answer in the Inbox)
 * scrolls into the room above the keyboard (ORCA-1765).
 */
export function useTeamSheetScrollKeeper(
  scrollRef: RefObject<Animated.ScrollView | null>,
  scrollY: SharedValue<number>,
  open: boolean,
  anchorBottom: boolean
): (event: LayoutChangeEvent) => void {
  const viewport = useRef(0)
  const reveal = useCallback(
    (top: number): void => {
      const field = focusedTextInput()
      const inner = innerViewOf(scrollRef.current)
      if (!field || !inner || viewport.current <= 0) {
        return
      }
      // Why measureLayout: it fails for a box outside the sheet's content, as the composer below it.
      field.measureLayout(
        inner,
        (_x, y, _width, height) => {
          const to = teamSheetRevealTopOf(top, viewport.current, y, height)
          if (to !== null) {
            scrollRef.current?.scrollTo({ y: to, animated: false })
          }
        },
        () => {}
      )
    },
    [scrollRef]
  )
  useEffect(() => {
    if (!open) {
      return
    }
    // Why didShow on iOS too: moving between boxes shows the keyboard again but changes no layout.
    const sub = Keyboard.addListener('keyboardDidShow', () => reveal(scrollY.value))
    return () => sub.remove()
  }, [open, reveal, scrollY])
  return (event) => {
    const next = event.nativeEvent.layout.height
    let top = scrollY.value
    if (anchorBottom && viewport.current > 0 && next !== viewport.current) {
      top = Math.max(0, scrollY.value + viewport.current - next)
      scrollRef.current?.scrollTo({ y: top, animated: false })
    }
    const changed = next !== viewport.current
    viewport.current = next
    if (open && changed) {
      reveal(top)
    }
  }
}

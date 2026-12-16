import { useEffect, useRef, useState, type RefObject } from 'react'
import { Keyboard, Platform, type LayoutChangeEvent } from 'react-native'
import type Animated from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { resolveBottomDrawerKeyboardInset } from '../components/bottom-drawer-keyboard-inset'

/**
 * How far the open Team sheet raises its composer or dock above the keyboard (ORCA-1765). The sheet
 * is pinned to the screen's bottom edge, and an edge-to-edge window does not shrink for the keyboard.
 * Its composer and dock already pad by the bottom inset, hence the content-sized drawer's contract.
 */
export function useTeamSheetKeyboardLift(bottomInset: number, open: boolean): number {
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const onShow = Keyboard.addListener(showEvent, (event) =>
      setKeyboardHeight(event.endCoordinates.height)
    )
    const onHide = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0))
    return () => {
      onShow.remove()
      onHide.remove()
    }
  }, [])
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

/**
 * The sheet's onLayout: while `active`, a shorter or taller scroll view keeps the same post at its
 * bottom edge, as a chat does when the keyboard or a longer draft takes room.
 */
export function useTeamThreadBottomAnchor(
  scrollRef: RefObject<Animated.ScrollView | null>,
  scrollY: SharedValue<number>,
  active: boolean
): (event: LayoutChangeEvent) => void {
  const viewport = useRef(0)
  return (event) => {
    const next = event.nativeEvent.layout.height
    if (active && viewport.current > 0 && next !== viewport.current) {
      const y = Math.max(0, scrollY.value + viewport.current - next)
      scrollRef.current?.scrollTo({ y, animated: false })
    }
    viewport.current = next
  }
}

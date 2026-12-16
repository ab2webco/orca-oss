import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

/**
 * The on-screen keyboard's height, 0 while it is hidden. An edge-to-edge window does not shrink
 * for the keyboard, so a screen that must keep something above it pads by this itself.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const onShow = Keyboard.addListener(showEvent, (event) =>
      setHeight(event.endCoordinates.height)
    )
    const onHide = Keyboard.addListener(hideEvent, () => setHeight(0))
    return () => {
      onShow.remove()
      onHide.remove()
    }
  }, [])
  return height
}

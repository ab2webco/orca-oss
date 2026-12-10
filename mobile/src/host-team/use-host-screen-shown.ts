import { useCallback, useState } from 'react'
import { useFocusEffect } from 'expo-router'

/** The host screen is on screen: focused, or the tablet's sidebar host list, which is never a focused route. */
export function useHostScreenShown(embedded: boolean): boolean {
  const [focused, setFocused] = useState(false)
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, [])
  )
  return embedded || focused
}

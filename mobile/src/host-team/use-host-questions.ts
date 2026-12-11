import { useCallback, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import type { RpcClient } from '../transport/rpc-client'
import {
  useGameOwnerQuestions,
  type GameOwnerQuestionsInbox
} from '../game-inbox/use-game-owner-questions'

/** The host's open owner questions, read each time its screen shows; the tablet sidebar is never focused. */
export function useHostQuestions(
  client: RpcClient | null,
  connected: boolean,
  embedded: boolean
): GameOwnerQuestionsInbox {
  const [focused, setFocused] = useState(false)
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, [])
  )
  return useGameOwnerQuestions(client, connected, connected && (embedded || focused))
}

import { useEffect, useState } from 'react'

// Why one read per window: the signed-in GitHub user does not change while the app runs.
let read: Promise<string | null> | null = null

function viewerAvatar(): Promise<string | null> {
  // Why the guards: a test or an older preload may have no GitHub bridge at all.
  read ??= (window.api?.gh?.viewer?.() ?? Promise.resolve(null))
    .then((viewer) => viewer?.avatarUrl ?? null)
    .catch(() => null)
  return read
}

/** The person's GitHub avatar for their Team thread posts; null without GitHub sign-in. */
export function useGitHubViewerAvatar(): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void viewerAvatar().then((next) => {
      if (live) {
        setUrl(next)
      }
    })
    return () => {
      live = false
    }
  }, [])
  return url
}

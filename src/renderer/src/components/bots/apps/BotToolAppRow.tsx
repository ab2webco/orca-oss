// ORCA-1731 stand-in: Add an MCP server draws a server's logo only. Why no Composio logo: it would load
// from Composio's servers, a runtime dependency our build does not take on.
import React from 'react'
import { Wrench } from 'lucide-react'
import { BotAppBrandLogo, hasBotAppBrand } from './BotAppBrandLogo'
import { BotAppLogo } from './BotAppRow'

const normalize = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '')

/** The words of a URL's host, most specific first: mcp.figma.com → mcp, figma. */
function hostWords(detail: string | undefined): string[] {
  if (!detail || !/^https?:\/\//i.test(detail)) {
    return []
  }
  try {
    return new URL(detail).hostname.split('.').slice(0, -1)
  } catch {
    return []
  }
}

/** A tool's brand by its name ("sentry"), then by its server's host; else the generic icon. */
export function BotToolLogo({
  name,
  detail,
  size = 'md'
}: {
  name: string
  detail?: string
  size?: 'sm' | 'md' | 'lg'
}): React.JSX.Element {
  const brand = [name, ...hostWords(detail)].map(normalize).find((word) => hasBotAppBrand(word))
  if (brand) {
    return <BotAppBrandLogo app={{ id: brand }} size={size} />
  }
  return (
    <BotAppLogo
      plain
      size={size}
      icon={<Wrench className={size === 'sm' ? 'size-3' : size === 'lg' ? 'size-5' : 'size-4'} />}
    />
  )
}

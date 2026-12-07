import { seedAutoCompactWindow } from './auto-compact-window-seed'
import { parseVaultConfig } from './hook-service-vault-statusline'
import { applyGuestPreCompactGate } from './precompact-gate-install'

/**
 * Managed compaction for a WSL vault's settings.json: the 400k window seed and the guest-side
 * PreCompact gate (ORCA-1595). Its Claude runs in the guest, so the vault's other managed entries,
 * which name host scripts, stay out. Null when nothing changes or the file cannot be read.
 */
export function ensureWslVaultCompaction(currentSettingsJson: string | null): string | null {
  const config = parseVaultConfig(currentSettingsJson)
  if (!config) {
    return null
  }
  const nextConfig = applyGuestPreCompactGate(seedAutoCompactWindow(config))
  if (JSON.stringify(nextConfig) === JSON.stringify(config)) {
    return null
  }
  return `${JSON.stringify(nextConfig, null, 2)}\n`
}

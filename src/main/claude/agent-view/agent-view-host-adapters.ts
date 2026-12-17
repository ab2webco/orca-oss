import type { SFTPWrapper } from 'ssh2'
import type { HooksConfig } from '../../agent-hooks/hook-config-types'
import { writeHooksJson } from '../../agent-hooks/installer-utils'

// Why: upstream's installer tree is not ported; these keep its call shapes over our flat installer files.

export async function writeHooksJsonAsync(
  configPath: string,
  config: HooksConfig,
  options?: { preserveMode?: boolean; serialized?: string }
): Promise<void> {
  writeHooksJson(configPath, config, options)
}

export function renamePlain(sftp: SFTPWrapper, from: string, to: string): Promise<void> {
  return new Promise((resolve, reject) =>
    sftp.rename(from, to, (error) => (error ? reject(error) : resolve()))
  )
}

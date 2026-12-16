// Ours at upstream's path: upstream stamps every input of a chat's model list; the agent CLI update
// only needs to know when the installed file changed, so this stamps the file the command runs.

import { realpath, stat } from 'node:fs/promises'

export async function agentModelCatalogInputStamp(input: {
  command: string
  cwd: string
  env: Record<string, string>
}): Promise<string> {
  try {
    const file = await realpath(input.command)
    const info = await stat(file)
    return `${file}:${info.size}:${info.mtimeMs}:${info.ino}`
  } catch {
    return `missing:${input.command}`
  }
}

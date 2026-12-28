import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const rendererDir = resolve(import.meta.dirname, '..')
const OWNER = join('lib', 'local-host-display-label.ts')
// Why a second owner: Team names this machine This Mac or This computer, since the shared Spanish
// label "Este equipo" reads there as "this team" (ORCA-1783).
const TEAM_OWNER = join('lib', 'team-local-host-label.ts')
// Why these three: each names the local machine with the shared 'Local Mac' wording.
const SHARED_LABELS =
  /\b(getLocalExecutionHostLabel|getExecutionHostLabel|buildExecutionHostRegistry)\b/
const LITERAL_LABEL = /'This computer'/
// Why: a verbatim upstream copy cannot change; the routing rule covers the code we write.
const VERBATIM = new Set(
  readFileSync(resolve(rendererDir, '../../../config/upstream-port/verbatim-paths.txt'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('src/renderer/src/'))
    .map((line) => line.slice('src/renderer/src/'.length))
)

function sources(): string[] {
  return readdirSync(rendererDir, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$|test-fixtures/.test(file))
    .filter((file) => file !== OWNER && !VERBATIM.has(file.split('\\').join('/')))
}

// Why (ORCA-1149): every surface must show the local machine through one translated label.
describe('local host label routing', () => {
  it('builds host labels only through local-host-display-label', () => {
    const offenders = sources().filter((file) =>
      SHARED_LABELS.test(readFileSync(join(rendererDir, file), 'utf8'))
    )
    expect(offenders).toEqual([])
  })

  it('spells This computer nowhere else', () => {
    const offenders = sources().filter(
      (file) =>
        file !== TEAM_OWNER && LITERAL_LABEL.test(readFileSync(join(rendererDir, file), 'utf8'))
    )
    expect(offenders).toEqual([])
  })
})

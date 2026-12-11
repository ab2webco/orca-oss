const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const projectRoot = __dirname
const sharedRoot = path.resolve(projectRoot, '..', 'src', 'shared')
// Why: the Team view's faces come from the game's own sprites, as on the desktop card.
const gameHooksRoot = path.resolve(
  projectRoot,
  '..',
  'resources',
  'claude-plugins',
  'orca-game',
  'hooks'
)
const teamSceneRoot = path.resolve(
  projectRoot,
  '..',
  'src',
  'renderer',
  'src',
  'components',
  'team-scene'
)

const config = getDefaultConfig(projectRoot)

// Why: mobile source-control prompts use the same pure builders as desktop.
// Metro only watches mobile/ by default, so make repo-root shared modules visible.
config.watchFolders = Array.from(
  new Set([...(config.watchFolders ?? []), sharedRoot, gameHooksRoot, teamSceneRoot])
)

module.exports = config

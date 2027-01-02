const fs = require('node:fs')
const path = require('node:path')
const {
  IOSConfig,
  withAppDelegate,
  withDangerousMod,
  withInfoPlist,
  withXcodeProject
} = require('expo/config-plugins')
const {
  SCENE_DELEGATE_FILE,
  SCENE_DELEGATE_SOURCE,
  addSceneManifest,
  moveReactNativeStartToScene
} = require('./ios-scene-lifecycle-sources')

// Why a plugin: Expo 55 has no scene support (SDK 58 adds it, 57.0.23 as an opt-in: expo.fyi/ios-scene-lifecycle) and prebuild regenerates ios/.
module.exports = function withIosSceneLifecycle(config) {
  config = withInfoPlist(config, (cfg) => {
    cfg.modResults = addSceneManifest(cfg.modResults)
    return cfg
  })

  config = withAppDelegate(config, (cfg) => {
    if (cfg.modResults.language !== 'swift') {
      throw new Error(
        `AppDelegate is ${cfg.modResults.language}; the scene life cycle plugin expects swift`
      )
    }
    cfg.modResults.contents = moveReactNativeStartToScene(cfg.modResults.contents)
    return cfg
  })

  config = withDangerousMod(config, [
    'ios',
    (cfg) => {
      const projectName = IOSConfig.XcodeUtils.getProjectName(cfg.modRequest.projectRoot)
      const target = path.join(cfg.modRequest.platformProjectRoot, projectName, SCENE_DELEGATE_FILE)
      fs.writeFileSync(target, SCENE_DELEGATE_SOURCE)
      return cfg
    }
  ])

  return withXcodeProject(config, (cfg) => {
    const projectName = IOSConfig.XcodeUtils.getProjectName(cfg.modRequest.projectRoot)
    const filepath = `${projectName}/${SCENE_DELEGATE_FILE}`
    if (!cfg.modResults.hasFile(filepath)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
        filepath,
        groupName: projectName,
        project: cfg.modResults
      })
    }
    return cfg
  })
}

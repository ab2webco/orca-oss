import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SCENE_DELEGATE_SOURCE } from '../plugins/ios-scene-lifecycle-sources'

type XcodeProject = { hasFile: (path: string) => unknown; writeSync: () => string }
type ModConfig = {
  modResults: unknown
  modRequest: Record<string, unknown>
  mods: { ios: Record<string, (config: ModConfig) => Promise<ModConfig>> }
}

const requireFromHere = createRequire(import.meta.url)
const withIosSceneLifecycle = requireFromHere('../plugins/ios-scene-lifecycle.js') as (
  config: object
) => ModConfig
const { IOSConfig } = requireFromHere('expo/config-plugins') as {
  IOSConfig: { XcodeUtils: { getPbxproj: (projectRoot: string) => XcodeProject } }
}

function fixture(name: string): string {
  return fileURLToPath(new URL(`../plugins/${name}`, import.meta.url))
}

let projectRoot: string

// An ios/ folder as Expo 55 prebuild leaves it before the plugin's mods run.
beforeEach(() => {
  projectRoot = mkdtempSync(join(tmpdir(), 'orca-scene-plugin-'))
  mkdirSync(join(projectRoot, 'ios', 'OrcaLab'), { recursive: true })
  mkdirSync(join(projectRoot, 'ios', 'OrcaLab.xcodeproj'))
  copyFileSync(
    fixture('expo-generated-AppDelegate.swift'),
    join(projectRoot, 'ios', 'OrcaLab', 'AppDelegate.swift')
  )
  copyFileSync(
    fixture('expo-generated-project.pbxproj'),
    join(projectRoot, 'ios', 'OrcaLab.xcodeproj', 'project.pbxproj')
  )
})

afterEach(() => {
  rmSync(projectRoot, { recursive: true, force: true })
})

async function runIosMod(modName: string, modResults: unknown): Promise<unknown> {
  const config = withIosSceneLifecycle({ name: 'Orca Lab', slug: 'orca-mobile' })
  const result = await config.mods.ios[modName]({
    ...config,
    modResults,
    modRequest: {
      platform: 'ios',
      modName,
      introspect: false,
      projectRoot,
      platformProjectRoot: join(projectRoot, 'ios')
    }
  })
  return result.modResults
}

// Why pinned: the Info.plist names SceneDelegate, so a build without the file or without it in
// the target's sources has no scene delegate and closes at launch on iOS 27 (ORCA-1841).
describe('iOS scene life cycle plugin in the native project', () => {
  it('writes SceneDelegate.swift next to the AppDelegate', async () => {
    await runIosMod('dangerous', undefined)

    expect(readFileSync(join(projectRoot, 'ios', 'OrcaLab', 'SceneDelegate.swift'), 'utf8')).toBe(
      SCENE_DELEGATE_SOURCE
    )
  })

  it('compiles SceneDelegate.swift into the app target, once across prebuilds', async () => {
    const stock = IOSConfig.XcodeUtils.getPbxproj(projectRoot)
    expect(stock.hasFile('OrcaLab/SceneDelegate.swift')).toBeFalsy()

    const once = (await runIosMod('xcodeproj', stock)) as XcodeProject
    const twice = (await runIosMod('xcodeproj', once)) as XcodeProject
    const pbxproj = twice.writeSync()

    expect(twice.hasFile('OrcaLab/SceneDelegate.swift')).toBeTruthy()
    // One PBXBuildFile entry plus one line in the target's Sources build phase.
    expect(pbxproj.split('/* SceneDelegate.swift in Sources */').length - 1).toBe(2)
    const sourcesPhase = /Begin PBXSourcesBuildPhase section([\s\S]*)End PBXSourcesBuildPhase/.exec(
      pbxproj
    )?.[1]
    expect(sourcesPhase).toContain('SceneDelegate.swift in Sources')
    expect(sourcesPhase).toContain('AppDelegate.swift in Sources')
  })
})

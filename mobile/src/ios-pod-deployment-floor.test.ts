import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const PLUGIN_PATH = './plugins/ios-pod-deployment-floor.js'

function read(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(`../${relativePath}`, import.meta.url)), 'utf8')
}

// Captured from `npx expo prebuild --platform ios --no-install` on Expo 55.
const stockPodfile = read('plugins/expo-generated-Podfile')

const appConfig = JSON.parse(read('app.json')) as {
  expo: { plugins: (string | unknown[])[] }
}

type PodfileMod = (config: {
  modResults: { contents: string }
  modRequest: Record<string, unknown>
}) => Promise<{ modResults: { contents: string } }>

const requirePlugin = createRequire(import.meta.url)
const withIosPodDeploymentFloor = requirePlugin(`.${PLUGIN_PATH}`) as ((config: object) => {
  mods: { ios: { podfile: PodfileMod } }
}) & { raisePodsBelowAppFloor: (podfile: string) => string }

async function runPodfileMod(contents: string): Promise<string> {
  const config = withIosPodDeploymentFloor({ name: 'Orca Lab', slug: 'orca-mobile' })
  const result = await config.mods.ios.podfile({
    ...config,
    modResults: { contents },
    modRequest: { platform: 'ios', modName: 'podfile', introspect: false }
  })
  return result.modResults.contents
}

// Why pinned: Xcode 27 fails the whole build on a pod below iOS 15.0, and only an Xcode 27 run shows it (ORCA-1841).
describe('iOS pod deployment floor config plugin', () => {
  it('is registered in app.json, so prebuild applies it', () => {
    const registered = appConfig.expo.plugins.map((plugin) =>
      Array.isArray(plugin) ? plugin[0] : plugin
    )
    expect(registered).toContain(PLUGIN_PATH)
  })

  it('raises only pod targets below the app floor, after React Native post install', async () => {
    const podfile = await runPodfileMod(stockPodfile)

    const postInstall = podfile.slice(podfile.indexOf('post_install do |installer|'))
    expect(postInstall.indexOf('react_native_post_install(')).toBeLessThan(
      postInstall.indexOf('pod_floor = Gem::Version.new(')
    )
    // The floor is the Podfile's own platform value, so the app's minimum iOS stays where it is.
    expect(stockPodfile).toContain(
      "platform :ios, podfile_properties['ios.deploymentTarget'] || '15.1'"
    )
    expect(podfile).toContain(
      "pod_floor = Gem::Version.new(podfile_properties['ios.deploymentTarget'] || '15.1')"
    )
    expect(podfile).toContain('if current && Gem::Version.new(current) < pod_floor')
    expect(podfile.replace(/\n {4}# Pods below[\s\S]*?\n {4}end\n/, '\n')).toBe(stockPodfile)
  })

  it('leaves an already raised Podfile alone on a second prebuild', () => {
    const once = withIosPodDeploymentFloor.raisePodsBelowAppFloor(stockPodfile)
    expect(withIosPodDeploymentFloor.raisePodsBelowAppFloor(once)).toBe(once)
  })

  it('fails prebuild when Expo changes the post install call it anchors on', async () => {
    const changed = stockPodfile.replace('react_native_post_install(', 'rn_post_install(')
    await expect(runPodfileMod(changed)).rejects.toThrow(/react_native_post_install/)
  })
})

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  SCENE_DELEGATE_SOURCE,
  moveReactNativeStartToScene
} from '../plugins/ios-scene-lifecycle-sources'

const PLUGIN_PATH = './plugins/ios-scene-lifecycle.js'

function read(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(`../${relativePath}`, import.meta.url)), 'utf8')
}

// Captured from `npx expo prebuild --platform ios --no-install` on Expo 55, so the
// anchor is the one Expo emits, not a hand-written copy.
const stockAppDelegate = read('plugins/expo-generated-AppDelegate.swift')

const appConfig = JSON.parse(read('app.json')) as {
  expo: { plugins: (string | unknown[])[] }
}

type ModConfig = {
  modResults: unknown
  modRequest: Record<string, unknown>
  mods: { ios: Record<string, (config: ModConfig) => Promise<ModConfig>> }
}

const requirePlugin = createRequire(import.meta.url)
const withIosSceneLifecycle = requirePlugin(`.${PLUGIN_PATH}`) as (config: object) => ModConfig

// Runs one iOS mod the way prebuild does: through the plugin's registered chain.
async function runIosMod(modName: string, modResults: unknown): Promise<unknown> {
  const config = withIosSceneLifecycle({ name: 'Orca Lab', slug: 'orca-mobile' })
  const result = await config.mods.ios[modName]({
    ...config,
    modResults,
    modRequest: { platform: 'ios', modName, introspect: false }
  })
  return result.modResults
}

// Why pinned: linked against the iOS 27 SDK, an app without a scene manifest stops at
// launch, and nothing short of an iOS 27 run shows it (ORCA-1841, TN3187).
describe('iOS scene life cycle config plugin', () => {
  it('is registered in app.json, so prebuild applies it', () => {
    const registered = appConfig.expo.plugins.map((plugin) =>
      Array.isArray(plugin) ? plugin[0] : plugin
    )
    expect(registered).toContain(PLUGIN_PATH)
  })

  it('declares one window scene whose delegate is the generated SceneDelegate', async () => {
    const infoPlist = (await runIosMod('infoPlist', { CFBundleName: 'Orca Lab' })) as Record<
      string,
      unknown
    >

    expect(infoPlist.CFBundleName).toBe('Orca Lab')
    expect(infoPlist.UIApplicationSceneManifest).toEqual({
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate'
          }
        ]
      }
    })
  })

  it('stops the app delegate from starting React Native into a screen window', async () => {
    expect(stockAppDelegate).toContain('window = UIWindow(frame: UIScreen.main.bounds)')

    const appDelegate = (await runIosMod('appDelegate', {
      language: 'swift',
      contents: stockAppDelegate
    })) as { contents: string }

    expect(appDelegate.contents).not.toContain('UIScreen.main')
    expect(appDelegate.contents).not.toContain('startReactNative')
    // The scene delegate reads the factory the app delegate still builds at launch.
    expect(appDelegate.contents).toContain('reactNativeFactory = factory')
    expect(appDelegate.contents).toContain('RCTLinkingManager.application(app, open: url')
  })

  it('leaves an already converted app delegate alone on a second prebuild', () => {
    const once = moveReactNativeStartToScene(stockAppDelegate)
    expect(moveReactNativeStartToScene(once)).toBe(once)
  })

  it('fails prebuild instead of shipping a scene-less launch when Expo changes its template', async () => {
    const changed = stockAppDelegate.replace('UIScreen.main.bounds', 'UIScreen.main.nativeBounds')
    await expect(
      runIosMod('appDelegate', { language: 'swift', contents: changed })
    ).rejects.toThrow(/launch window block/)
    await expect(
      runIosMod('appDelegate', { language: 'objcpp', contents: stockAppDelegate })
    ).rejects.toThrow(/expects swift/)
  })
})

// The body of scene(_:willConnectTo:options:), up to the next delegate method.
const connectBody = /willConnectTo session[\s\S]*?\n  func sceneDidDisconnect/.exec(
  SCENE_DELEGATE_SOURCE
)?.[0]

describe('generated SceneDelegate', () => {
  it('starts React Native once per process and hands its root view to a reconnected scene', () => {
    expect(connectBody).toBeDefined()
    const body = connectBody ?? ''
    expect(body.split('startReactNative').length - 1).toBe(1)
    expect(body).toMatch(
      /if let reactRootViewController = Self\.reactRootViewController \{\s*window\.rootViewController = reactRootViewController\s*window\.makeKeyAndVisible\(\)\s*\} else \{/
    )
    const start = body.indexOf('factory.startReactNative(')
    expect(start).toBeGreaterThan(body.indexOf('} else {'))
    expect(
      body.indexOf('Self.reactRootViewController = window.rootViewController')
    ).toBeGreaterThan(start)
    // The disconnected window lets go of the root view controller the next window takes.
    expect(SCENE_DELEGATE_SOURCE).toMatch(
      /func sceneDidDisconnect[^}]*window\?\.rootViewController = nil/
    )
  })

  it('forwards the links and activities a scene connects with, on first start and on reconnect', () => {
    const body = connectBody ?? ''
    const afterStart = body.slice(
      body.indexOf('Self.reactRootViewController = window.rootViewController')
    )
    const branchesEnd = afterStart.indexOf('\n    }\n')
    const forwards = afterStart.slice(branchesEnd)
    expect(branchesEnd).toBeGreaterThan(0)
    expect(forwards).toContain('connectionOptions.urlContexts.forEach { open($0) }')
    expect(forwards).toContain('connectionOptions.userActivities.forEach { continueActivity($0) }')
  })

  it('starts React Native into a window of the connecting scene', () => {
    expect(SCENE_DELEGATE_SOURCE).toContain(
      'class SceneDelegate: UIResponder, UIWindowSceneDelegate'
    )
    expect(SCENE_DELEGATE_SOURCE).toContain('UIWindow(windowScene: windowScene)')
    expect(SCENE_DELEGATE_SOURCE).toContain('appDelegate.window = window')
    expect(SCENE_DELEGATE_SOURCE).toMatch(/factory\.startReactNative\(\s*withModuleName: "main"/)
  })

  it('hands a cold-start pairing link to Linking.getInitialURL through launch options', () => {
    expect(SCENE_DELEGATE_SOURCE).toContain('url: connectionOptions.urlContexts.first?.url')
    expect(SCENE_DELEGATE_SOURCE).toContain('"UIApplicationLaunchOptionsURLKey"')
    expect(SCENE_DELEGATE_SOURCE).toContain('"UIApplicationLaunchOptionsUserActivityDictionaryKey"')
  })

  it('forwards warm links and activities to the app delegate, which calls RCTLinkingManager', () => {
    expect(SCENE_DELEGATE_SOURCE).toMatch(/openURLContexts URLContexts[^}]*open\(\$0\)/)
    expect(SCENE_DELEGATE_SOURCE).toMatch(
      /continue userActivity: NSUserActivity\)[^}]*continueActivity/
    )
    expect(SCENE_DELEGATE_SOURCE).toContain(
      'application(\n      UIApplication.shared, open: context.url'
    )
    expect(SCENE_DELEGATE_SOURCE).toContain('continue: userActivity, restorationHandler')
  })

  it('forwards scene life-cycle events that UIKit no longer sends the app delegate', () => {
    for (const event of [
      'applicationDidBecomeActive',
      'applicationWillResignActive',
      'applicationWillEnterForeground',
      'applicationDidEnterBackground'
    ]) {
      expect(SCENE_DELEGATE_SOURCE).toContain(`?.${event}(UIApplication.shared)`)
    }
  })
})

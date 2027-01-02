// Kept apart from ios-scene-lifecycle.js so tests run these on the AppDelegate Expo 55 generates.

const SCENE_DELEGATE_CLASS = 'SceneDelegate'
const SCENE_DELEGATE_FILE = `${SCENE_DELEGATE_CLASS}.swift`

const SCENE_MANIFEST = {
  UIApplicationSupportsMultipleScenes: false,
  UISceneConfigurations: {
    UIWindowSceneSessionRoleApplication: [
      {
        UISceneConfigurationName: 'Default Configuration',
        UISceneDelegateClassName: `$(PRODUCT_MODULE_NAME).${SCENE_DELEGATE_CLASS}`
      }
    ]
  }
}

// Under scenes the window must come from the connecting UIWindowScene, not the screen at launch.
const LAUNCH_WINDOW_BLOCK = `#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif
`

const SCENE_START_MARKER = '// React Native starts in SceneDelegate (ORCA-1841).'

function moveReactNativeStartToScene(appDelegate) {
  if (appDelegate.includes(SCENE_START_MARKER)) {
    return appDelegate
  }
  const occurrences = appDelegate.split(LAUNCH_WINDOW_BLOCK).length - 1
  if (occurrences !== 1) {
    throw new Error(
      `AppDelegate.swift has ${occurrences} copies of Expo's launch window block; ` +
        'the scene life cycle plugin expects exactly one (ORCA-1841)'
    )
  }
  return appDelegate.replace(LAUNCH_WINDOW_BLOCK, `    ${SCENE_START_MARKER}\n`)
}

function addSceneManifest(infoPlist) {
  return { ...infoPlist, UIApplicationSceneManifest: SCENE_MANIFEST }
}

const SCENE_DELEGATE_SOURCE = `internal import Expo
import React
import UIKit

// From plugins/ios-scene-lifecycle.js: linked against the iOS 27 SDK, an app without scenes stops at launch (TN3187).
class ${SCENE_DELEGATE_CLASS}: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  // Kept when iOS disconnects the scene, so the next one shows the same app state; only the window is let go, not the surface's memory.
  private static var reactRootViewController: UIViewController?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
      let appDelegate = UIApplication.shared.delegate as? AppDelegate,
      let factory = appDelegate.reactNativeFactory
    else {
      return
    }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window

    if let reactRootViewController = Self.reactRootViewController {
      window.rootViewController = reactRootViewController
      window.makeKeyAndVisible()
    } else {
      let browsingWebActivity = connectionOptions.userActivities.first {
        $0.activityType == NSUserActivityTypeBrowsingWeb
      }
      factory.startReactNative(
        withModuleName: "main",
        in: window,
        launchOptions: Self.launchOptions(
          url: connectionOptions.urlContexts.first?.url,
          userActivity: browsingWebActivity
        )
      )
      Self.reactRootViewController = window.rootViewController
    }

    connectionOptions.urlContexts.forEach { open($0) }
    connectionOptions.userActivities.forEach { continueActivity($0) }
  }

  func sceneDidDisconnect(_ scene: UIScene) {
    window?.rootViewController = nil
    if let appDelegate = UIApplication.shared.delegate as? AppDelegate, appDelegate.window === window {
      appDelegate.window = nil
    }
    window = nil
  }

  // UIKit stops calling the app delegate's life-cycle methods under scenes; Expo's subscribers still listen there.
  func sceneDidBecomeActive(_ scene: UIScene) {
    (UIApplication.shared.delegate as? AppDelegate)?.applicationDidBecomeActive(UIApplication.shared)
  }

  func sceneWillResignActive(_ scene: UIScene) {
    (UIApplication.shared.delegate as? AppDelegate)?.applicationWillResignActive(UIApplication.shared)
  }

  func sceneWillEnterForeground(_ scene: UIScene) {
    (UIApplication.shared.delegate as? AppDelegate)?.applicationWillEnterForeground(UIApplication.shared)
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    (UIApplication.shared.delegate as? AppDelegate)?.applicationDidEnterBackground(UIApplication.shared)
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    URLContexts.forEach { open($0) }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    continueActivity(userActivity)
  }

  // The app delegate's overrides already hand links to RCTLinkingManager and Expo's subscribers.
  private func open(_ context: UIOpenURLContext) {
    var options: [UIApplication.OpenURLOptionsKey: Any] = [.openInPlace: context.options.openInPlace]
    if let sourceApplication = context.options.sourceApplication {
      options[.sourceApplication] = sourceApplication
    }
    if let annotation = context.options.annotation {
      options[.annotation] = annotation
    }
    _ = (UIApplication.shared.delegate as? AppDelegate)?.application(
      UIApplication.shared, open: context.url, options: options)
  }

  private func continueActivity(_ userActivity: NSUserActivity) {
    _ = (UIApplication.shared.delegate as? AppDelegate)?.application(
      UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }

  // Linking.getInitialURL() reads only launch options, which carry no URL under scenes.
  private static func launchOptions(
    url: URL?,
    userActivity: NSUserActivity?
  ) -> [UIApplication.LaunchOptionsKey: Any]? {
    var launchOptions: [UIApplication.LaunchOptionsKey: Any] = [:]
    if let url {
      launchOptions[UIApplication.LaunchOptionsKey(rawValue: "UIApplicationLaunchOptionsURLKey")] = url
    }
    if let userActivity {
      launchOptions[UIApplication.LaunchOptionsKey(rawValue: "UIApplicationLaunchOptionsUserActivityDictionaryKey")] = [
        "UIApplicationLaunchOptionsUserActivityTypeKey": userActivity.activityType,
        "UIApplicationLaunchOptionsUserActivityKey": userActivity,
      ]
    }
    return launchOptions.isEmpty ? nil : launchOptions
  }
}
`

module.exports = {
  SCENE_DELEGATE_CLASS,
  SCENE_DELEGATE_FILE,
  SCENE_DELEGATE_SOURCE,
  SCENE_MANIFEST,
  addSceneManifest,
  moveReactNativeStartToScene
}

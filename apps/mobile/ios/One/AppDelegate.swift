import Foundation
import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
  let reactDelegate = ReactDelegate()
  lazy var factory = RCTReactNativeFactory(delegate: reactDelegate)

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    if let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
      let dbPath = docs.appendingPathComponent("one_personal_os.sqlite").path
      setenv("ONE_DB_PATH", dbPath, 1)
    }
    reactDelegate.dependencyProvider = RCTAppDependencyProvider()
    WidgetSchedule.register(factory: factory)
    return true
  }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func sceneDidBecomeActive(_ scene: UIScene) {
    WidgetSchedule.resume()
  }

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options: UIScene.ConnectionOptions
  ) {
    guard
      let scene = scene as? UIWindowScene,
      let app = UIApplication.shared.delegate as? AppDelegate
    else { return }
    let window = UIWindow(windowScene: scene)
    self.window = window
    app.factory.startReactNative(withModuleName: "One", in: window)
  }
}

final class ReactDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}

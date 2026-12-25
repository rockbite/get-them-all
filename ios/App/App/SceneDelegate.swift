import UIKit
import UserNotifications
import Capacitor
import FirebaseAnalytics
import FirebaseCore

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        // Expose the storyboard window to mediation SDKs before loading plugins.
        (UIApplication.shared.delegate as? AppDelegate)?.window = window
        // The storyboard creates the bridge. Load its plugins before delivering a launch event.
        let controller = window?.rootViewController as? CAPBridgeViewController
        controller?.loadViewIfNeeded()
        self.scene(scene, openURLContexts: connectionOptions.urlContexts)
        for activity in connectionOptions.userActivities {
            self.scene(scene, continue: activity)
        }
        if let response = connectionOptions.notificationResponse {
            controller?.bridge?.notificationRouter.userNotificationCenter(
                .current(), didReceive: response, withCompletionHandler: {})
        }
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        for context in contexts {
            let url = context.url
            // Custom schemes carry sign-in callbacks. Only web links go to Analytics after consent.
            if (url.scheme == "https" || url.scheme == "http"), FirebaseApp.app() != nil {
                Analytics.handleOpen(url)
            }
            var options: [UIApplication.OpenURLOptionsKey: Any] = [.openInPlace: context.options.openInPlace]
            options[.sourceApplication] = context.options.sourceApplication
            options[.annotation] = context.options.annotation
            _ = ApplicationDelegateProxy.shared.application(.shared, open: url, options: options)
        }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        if userActivity.activityType == NSUserActivityTypeBrowsingWeb, FirebaseApp.app() != nil {
            Analytics.handleUserActivity(userActivity)
        }
        _ = ApplicationDelegateProxy.shared.application(.shared, continue: userActivity, restorationHandler: { _ in })
    }
}

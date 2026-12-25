import UIKit
import Capacitor
import RockbiteHelpshift
import FirebaseAnalytics
import FirebaseCore

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {
    // InMobi accesses UIApplicationDelegate.window; SceneDelegate owns the window.
    weak var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Support startup stays dormant until dedicated Get Them Out configuration is activated.
        // RockbitePrivacy configures Firebase after consent and eligible ATT.
        return true
    }

    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
                     completionHandler: @escaping () -> Void) {
        guard FirebaseApp.app() != nil else { completionHandler(); return }
        Analytics.handleEvents(forBackgroundURLSession: identifier, completionHandler: completionHandler)
    }

    // Remote push: hand the APNs result to @capacitor/push-notifications and the local
    // RockbiteNotifications plugin (which exchanges the token for an FCM token).
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

}

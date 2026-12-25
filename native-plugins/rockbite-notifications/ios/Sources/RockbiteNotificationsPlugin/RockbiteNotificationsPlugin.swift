import Foundation
import UIKit
import Capacitor
import FirebaseCore
import FirebaseMessaging

/// Get Them Out notification helpers. The app supplies the default Firebase instance at launch,
/// while FCM waits for the existing remote-notification configuration.
/// FirebaseAppDelegateProxyEnabled is NO in Info.plist: the APNs token is handed to FCM here,
/// from the notification AppDelegate posts for @capacitor/push-notifications.
@objc(RockbiteNotificationsPlugin)
public class RockbiteNotificationsPlugin: CAPPlugin, CAPBridgedPlugin, MessagingDelegate {
    public let identifier = "RockbiteNotificationsPlugin"
    public let jsName = "RockbiteNotifications"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "configureFirebase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fcmToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise)
    ]

    override public func load() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(apnsTokenReceived(_:)),
            name: .capacitorDidRegisterForRemoteNotifications,
            object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(["firebaseConfigured": FirebaseApp.app() != nil])
    }

    @objc func configureFirebase(_ call: CAPPluginCall) {
        guard let googleAppId = call.getString("googleAppId"), !googleAppId.isEmpty,
              let gcmSenderId = call.getString("gcmSenderId"), !gcmSenderId.isEmpty,
              let apiKey = call.getString("apiKey"), !apiKey.isEmpty,
              let projectId = call.getString("projectId"), !projectId.isEmpty else {
            call.reject("googleAppId, gcmSenderId, apiKey and projectId are required")
            return
        }
        DispatchQueue.main.async {
            if FirebaseApp.app() == nil {
                let options = FirebaseOptions(googleAppID: googleAppId, gcmSenderID: gcmSenderId)
                options.apiKey = apiKey
                options.projectID = projectId
                options.bundleID = Bundle.main.bundleIdentifier ?? ""
                FirebaseApp.configure(options: options)
            }
            Messaging.messaging().delegate = self
            // APNs registration triggers an explicit FCM token request while reminders are enabled.
            call.resolve(["firebaseConfigured": FirebaseApp.app() != nil])
        }
    }

    @objc func fcmToken(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard FirebaseApp.app() != nil else {
                call.reject("Firebase is not configured")
                return
            }
            guard Messaging.messaging().apnsToken != nil else {
                call.reject("APNs registration has not completed")
                return
            }
            Messaging.messaging().token { token, error in
                if let token = token {
                    call.resolve(["token": token])
                } else {
                    call.reject(error?.localizedDescription ?? "FCM token unavailable")
                }
            }
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let target: String
            if #available(iOS 16.0, *) {
                target = UIApplication.openNotificationSettingsURLString
            } else {
                target = UIApplication.openSettingsURLString
            }
            guard let url = URL(string: target) else {
                call.reject("Settings are unavailable")
                return
            }
            UIApplication.shared.open(url, options: [:]) { _ in call.resolve() }
        }
    }

    @objc private func apnsTokenReceived(_ notification: Notification) {
        guard let token = notification.object as? Data, FirebaseApp.app() != nil else { return }
        Messaging.messaging().apnsToken = token
    }

    public func messaging(_ messaging: Messaging, didReceiveRegistrationToken fcmToken: String?) {
        guard let token = fcmToken, !token.isEmpty else { return }
        notifyListeners("fcmToken", data: ["token": token])
    }
}

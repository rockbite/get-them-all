import Capacitor
import FirebaseAuth
import FirebaseCore
import OSLog
import UIKit

@objc(RockbiteFirebaseIdentityPlugin)
final class RockbiteFirebaseIdentityPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RockbiteFirebaseIdentityPlugin"
    let jsName = "RockbiteFirebaseIdentity"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "capabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "proof", returnType: CAPPluginReturnPromise)
    ]

    private static let appName = "get-them-out-account-auth"
    private static let log = Logger(subsystem: "com.rockbite.mobile", category: "FirebaseIdentity")
    private var activeMethod: String?
    private var warnedMissingConfig = false

    override func load() {
        NotificationCenter.default.addObserver(
            self, selector: #selector(openURL(_:)), name: .capacitorOpenURL, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc func capabilities(_ call: CAPPluginCall) {
        Task { @MainActor in
            call.resolve(["methods": methods()])
        }
    }

    @objc func proof(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                try await prove(call)
            } catch {
                call.reject("Sign-in did not complete.", IdentityFailure(error: error).rawValue)
            }
        }
    }

    @MainActor
    private func prove(_ call: CAPPluginCall) async throws {
        guard activeMethod == nil else { throw IdentityFailure.busy }
        guard let method = call.getString("method"), methods().contains(method),
              let mode = call.getString("mode"), ["link", "login", "add"].contains(mode) else {
            throw IdentityFailure.unavailable
        }
        activeMethod = method
        defer { activeMethod = nil }
        let auth = try openAuth()
        let expectedUid = call.getString("expectedFirebaseUid") ?? ""
        let add = mode == "add"

        let user: User
        if add {
            let linked = try matchingUser(auth, expectedUid)
            // Firebase can succeed before the workshop challenge does. Retry just the confirmation.
            if hasProvider(linked, method) {
                user = linked
            } else {
                let credential = try await requestCredential(method)
                let current = try matchingUser(auth, expectedUid)
                user = try await current.link(with: credential).user
            }
        } else {
            let credential = try await requestCredential(method)
            user = try await auth.signIn(with: credential).user
        }
        guard !user.isAnonymous, hasProvider(user, method),
              auth.currentUser?.uid == user.uid, !add || user.uid == expectedUid else {
            throw IdentityFailure.wrongIdentity
        }
        let token = try await user.getIDToken(forcingRefresh: true)
        guard !token.isEmpty, auth.currentUser?.uid == user.uid else { throw IdentityFailure.wrongIdentity }
        call.resolve([
            "idToken": token,
            "firebaseUid": user.uid,
            "method": method,
            "operation": add ? "link" : "signIn"
        ])
    }

    @MainActor
    private func requestCredential(_ method: String) async throws -> AuthCredential {
        guard var presenter = bridge?.viewController else { throw IdentityFailure.unavailable }
        while let presented = presenter.presentedViewController { presenter = presented }
        guard let window = presenter.viewIfLoaded?.window else { throw IdentityFailure.unavailable }
        switch method {
        case "google":
            return try await IOSGoogleSignIn.credential(clientID: value("googleIosClientId"), presenter: presenter)
        case "apple":
            return try await IOSAppleSignIn(window: window).credential()
        case "facebook":
            return try await IOSFacebookSignIn.credential(presenter: presenter)
        default:
            throw IdentityFailure.unavailable
        }
    }

    private func matchingUser(_ auth: Auth, _ expectedUid: String) throws -> User {
        guard let user = auth.currentUser, !user.isAnonymous, user.uid == expectedUid else {
            throw IdentityFailure.reconnect
        }
        return user
    }

    private func hasProvider(_ user: User, _ method: String) -> Bool {
        user.providerData.contains { $0.providerID == method + ".com" }
    }

    @MainActor
    private func openAuth() throws -> Auth {
        if FirebaseApp.app(name: Self.appName) == nil {
            let options = FirebaseOptions(googleAppID: value("iosAppId"), gcmSenderID: value("senderId"))
            options.apiKey = value("iosApiKey")
            options.projectID = value("projectId")
            options.bundleID = Bundle.main.bundleIdentifier ?? ""
            FirebaseApp.configure(name: Self.appName, options: options)
        }
        guard let app = FirebaseApp.app(name: Self.appName) else { throw IdentityFailure.unavailable }
        return Auth.auth(app: app)
    }

    @MainActor
    private func methods() -> [String] {
        let requested = value("providers").split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        let known = ["google", "apple", "facebook"].filter(requested.contains)
        guard !known.isEmpty else { return [] }
        let sender = value("senderId")
        guard matches(sender, "^[0-9]+$"), matches(value("iosAppId"), "^1:\(sender):ios:[0-9a-f]+$"),
              matches(value("iosApiKey"), "^AIza[A-Za-z0-9_-]{35}$"),
              matches(value("projectId"), "^[a-z][a-z0-9-]+$") else {
            warnMissingConfig()
            return []
        }
        let googleClient = value("googleIosClientId")
        let facebookAppId = value("facebookAppId")
        let facebookToken = value("facebookClientToken")
        let info = Bundle.main.infoDictionary ?? [:]
        let types = info["CFBundleURLTypes"] as? [[String: Any]] ?? []
        let schemes = types.flatMap { $0["CFBundleURLSchemes"] as? [String] ?? [] }
        let methods = known.filter { method in
            switch method {
            case "google":
                return matches(googleClient, "^[0-9]+-[a-z0-9]+\\.apps\\.googleusercontent\\.com$") &&
                    schemes.contains(IOSGoogleSignIn.callbackScheme(clientID: googleClient))
            case "facebook":
                return matches(facebookAppId, "^[0-9]+$") && matches(facebookToken, "^[a-zA-Z0-9]+$") &&
                    schemes.contains("fb" + facebookAppId) &&
                    info["FacebookAppID"] as? String == facebookAppId &&
                    info["FacebookClientToken"] as? String == facebookToken
            default:
                return true
            }
        }
        if methods.count != known.count { warnMissingConfig() }
        return methods
    }

    private func value(_ key: String) -> String {
        getConfig().getString(key)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    private func matches(_ value: String, _ pattern: String) -> Bool {
        value.range(of: pattern, options: .regularExpression) != nil
    }

    @MainActor
    private func warnMissingConfig() {
        guard !warnedMissingConfig else { return }
        warnedMissingConfig = true
        Self.log.warning("Sign-in configuration is incomplete for this build.")
    }

    @objc private func openURL(_ notification: Notification) {
        guard let payload = notification.object as? [String: Any],
              let url = payload["url"] as? URL else { return }
        let options = payload["options"] as? [UIApplication.OpenURLOptionsKey: Any] ?? [:]
        Task { @MainActor in
            if activeMethod == "google", url.scheme == IOSGoogleSignIn.callbackScheme(clientID: value("googleIosClientId")) {
                IOSGoogleSignIn.handleCallback(url)
            } else if activeMethod == "facebook", url.scheme == "fb" + value("facebookAppId") {
                IOSFacebookSignIn.handleCallback(url, options: options)
            }
        }
    }
}

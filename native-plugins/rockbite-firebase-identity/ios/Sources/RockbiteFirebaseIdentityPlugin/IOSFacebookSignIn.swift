import FacebookCore
import FacebookLogin
import FirebaseAuth
import UIKit

enum IOSFacebookSignIn {
    @MainActor
    static func credential(presenter: UIViewController) async throws -> AuthCredential {
        let nonce = try SignInNonce()
        guard let config = LoginConfiguration(permissions: ["public_profile"], tracking: .limited, nonce: nonce.digest) else {
            throw IdentityFailure.failed
        }

        // The plist disables auto-init, auto app events and advertising ID collection before SDK initialization.
        FacebookCore.ApplicationDelegate.shared.initializeSDK()
        Settings.shared.isAutoLogAppEventsEnabled = false
        Settings.shared.isAdvertiserIDCollectionEnabled = false
        let manager = LoginManager()
        manager.logOut()
        defer { manager.logOut() }

        return try await withCheckedThrowingContinuation { continuation in
            manager.logIn(viewController: presenter, configuration: config) { result in
                switch result {
                case .success:
                    guard let token = AuthenticationToken.current?.tokenString, !token.isEmpty else {
                        continuation.resume(throwing: IdentityFailure.failed)
                        return
                    }
                    continuation.resume(returning: OAuthProvider.credential(
                        providerID: .facebook, idToken: token, rawNonce: nonce.raw))
                case .cancelled:
                    continuation.resume(throwing: IdentityFailure.cancelled)
                case .failed:
                    continuation.resume(throwing: IdentityFailure.failed)
                }
            }
        }
    }

    @MainActor
    static func handleCallback(_ url: URL, options: [UIApplication.OpenURLOptionsKey: Any]) {
        _ = FacebookCore.ApplicationDelegate.shared.application(UIApplication.shared, open: url, options: options)
    }
}

import FirebaseAuth
import GoogleSignIn
import UIKit

enum IOSGoogleSignIn {
    static func callbackScheme(clientID: String) -> String {
        clientID.split(separator: ".").reversed().joined(separator: ".")
    }

    @MainActor
    static func credential(clientID: String, presenter: UIViewController) async throws -> AuthCredential {
        let signIn = GIDSignIn.sharedInstance
        signIn.configuration = GIDConfiguration(clientID: clientID)
        signIn.signOut()
        do {
            let result = try await signIn.signIn(withPresenting: presenter)
            guard let idToken = result.user.idToken?.tokenString, !idToken.isEmpty else {
                throw IdentityFailure.failed
            }
            return GoogleAuthProvider.credential(withIDToken: idToken, accessToken: result.user.accessToken.tokenString)
        } catch let error as NSError where error.domain == kGIDSignInErrorDomain && error.code == GIDSignInError.canceled.rawValue {
            throw IdentityFailure.cancelled
        }
    }

    @MainActor
    static func handleCallback(_ url: URL) {
        _ = GIDSignIn.sharedInstance.handle(url)
    }
}

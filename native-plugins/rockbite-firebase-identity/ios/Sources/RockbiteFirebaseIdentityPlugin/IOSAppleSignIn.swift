import AuthenticationServices
import FirebaseAuth
import UIKit

@MainActor
final class IOSAppleSignIn: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private let window: UIWindow
    private let nonce: SignInNonce
    private var controller: ASAuthorizationController?
    private var continuation: CheckedContinuation<AuthCredential, Error>?

    init(window: UIWindow) throws {
        self.window = window
        nonce = try SignInNonce()
    }

    func credential() async throws -> AuthCredential {
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.nonce = nonce.digest
        let controller = ASAuthorizationController(authorizationRequests: [request])
        self.controller = controller
        controller.delegate = self
        controller.presentationContextProvider = self
        return try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            controller.performRequests()
        }
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        window
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let token = String(data: tokenData, encoding: .utf8), !token.isEmpty else {
            complete(.failure(IdentityFailure.failed))
            return
        }
        complete(.success(OAuthProvider.appleCredential(withIDToken: token, rawNonce: nonce.raw, fullName: nil)))
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let failure: IdentityFailure = (error as? ASAuthorizationError)?.code == .canceled ? .cancelled : .failed
        complete(.failure(failure))
    }

    private func complete(_ result: Result<AuthCredential, Error>) {
        let pending = continuation
        continuation = nil
        controller = nil
        pending?.resume(with: result)
    }
}

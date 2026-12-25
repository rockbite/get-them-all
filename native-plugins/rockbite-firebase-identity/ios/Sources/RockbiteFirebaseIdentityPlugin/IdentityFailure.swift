import FirebaseAuth
import Foundation

enum IdentityFailure: String, Error {
    case busy = "AUTH_BUSY"
    case cancelled = "AUTH_CANCELLED"
    case connection = "AUTH_CONNECTION"
    case credentialInUse = "AUTH_CREDENTIAL_IN_USE"
    case failed = "AUTH_FAILED"
    case reconnect = "AUTH_RECONNECT_REQUIRED"
    case unavailable = "AUTH_UNAVAILABLE"
    case wrongIdentity = "AUTH_WRONG_IDENTITY"

    init(error: Error) {
        if let failure = error as? IdentityFailure {
            self = failure
            return
        }
        let nativeError = error as NSError
        guard nativeError.domain == AuthErrorDomain, let code = AuthErrorCode(rawValue: nativeError.code) else {
            self = .failed
            return
        }
        switch code {
        case .webContextCancelled: self = .cancelled
        case .networkError: self = .connection
        case .accountExistsWithDifferentCredential, .credentialAlreadyInUse, .emailAlreadyInUse:
            self = .credentialInUse
        case .invalidUserToken, .userTokenExpired, .requiresRecentLogin: self = .reconnect
        case .operationNotAllowed, .appNotAuthorized: self = .unavailable
        case .userMismatch: self = .wrongIdentity
        default: self = .failed
        }
    }
}

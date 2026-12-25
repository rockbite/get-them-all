import CryptoKit
import Foundation
import Security

struct SignInNonce {
    let raw: String
    let digest: String

    init() throws {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            throw IdentityFailure.failed
        }
        raw = bytes.map { String(format: "%02x", $0) }.joined()
        digest = SHA256.hash(data: Data(raw.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}

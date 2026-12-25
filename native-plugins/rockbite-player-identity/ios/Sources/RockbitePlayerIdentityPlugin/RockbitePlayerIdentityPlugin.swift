import Capacitor
import GameKit
import UIKit

/// Game Center identity proof for the Hobbyworld account backend. Game Center is not Sign in with Apple and
/// not StoreKit: the device only collects `fetchItems(forIdentityVerificationSignature:)`; the server verifies
/// Apple's signature, certificate chain, bundle ID and freshness before trusting `teamPlayerID`.
@objc(RockbitePlayerIdentityPlugin)
class RockbitePlayerIdentityPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RockbitePlayerIdentityPlugin"
    let jsName = "RockbitePlayerIdentity"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "proof", returnType: CAPPluginReturnPromise)
    ]
    private var pending: [(CAPPluginCall, Bool)] = []
    private var authenticating = false
    private var signInController: UIViewController?

    private var configured: Bool { Bundle.main.object(forInfoDictionaryKey: "RockbiteGameCenterEnabled") as? Bool == true }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let player = GKLocalPlayer.local
            call.resolve([
                "provider": "game_center",
                "available": self.configured && (!player.isUnderage || player.isAuthenticated),
                "authenticated": player.isAuthenticated,
                "reason": !self.configured ? "not_configured" : (player.isAuthenticated ? "" : "not_signed_in"),
                "deviceModel": "\(UIDevice.current.model) iOS \(UIDevice.current.systemVersion)"
            ])
        }
    }

    /// interactive=false never presents UI (launch); true presents the Game Center sheet if needed.
    @objc func proof(_ call: CAPPluginCall) {
        guard configured else { call.reject("Game Center is not configured for this build", "UNAVAILABLE"); return }
        let interactive = call.getBool("interactive") ?? false
        DispatchQueue.main.async {
            if GKLocalPlayer.local.isAuthenticated { self.sign(call); return }
            if let controller = self.signInController, interactive {
                self.pending.append((call, interactive))
                self.bridge?.viewController?.present(controller, animated: true)
                return
            }
            self.pending.append((call, interactive))
            self.authenticate()
        }
    }

    private func authenticate() {
        if authenticating { return }
        authenticating = true
        // Apple expects one handler for the app lifetime; it is called again when the player state changes.
        GKLocalPlayer.local.authenticateHandler = { [weak self] controller, error in
            guard let self = self else { return }
            self.authenticating = false
            if let controller = controller {
                self.signInController = controller
                let calls = self.pending; self.pending = []
                for (call, interactive) in calls {
                    if interactive {
                        self.pending.append((call, interactive))
                        self.bridge?.viewController?.present(controller, animated: true)
                    } else { call.reject("Game Center sign-in needed", "NOT_SIGNED_IN") }
                }
                return
            }
            self.signInController = nil
            let calls = self.pending; self.pending = []
            if GKLocalPlayer.local.isAuthenticated { for (call, _) in calls { self.sign(call) }; return }
            let code = Self.code(error)
            for (call, _) in calls { call.reject(error?.localizedDescription ?? "Game Center unavailable", code) }
        }
    }

    private func sign(_ call: CAPPluginCall) {
        let player = GKLocalPlayer.local
        guard let bundleId = Bundle.main.bundleIdentifier else { call.reject("Missing bundle id", "UNAVAILABLE"); return }
        player.fetchItems { publicKeyURL, signature, salt, timestamp, error in
            DispatchQueue.main.async {
                guard error == nil, let url = publicKeyURL, let signature = signature, let salt = salt else {
                    call.reject(error?.localizedDescription ?? "Game Center signature unavailable", Self.code(error)); return
                }
                call.resolve([
                    "provider": "game_center",
                    "proof": [
                        "publicKeyUrl": url.absoluteString,
                        "signature": signature.base64EncodedString(),
                        "salt": salt.base64EncodedString(),
                        "timestamp": NSNumber(value: timestamp),
                        "teamPlayerId": player.teamPlayerID,
                        "bundleId": bundleId
                    ]
                ])
            }
        }
    }

    private static func code(_ error: Error?) -> String {
        guard let error = error as? GKError else { return "UNAVAILABLE" }
        switch error.code {
        case .cancelled, .userDenied: return "CANCELLED"
        case .notAuthenticated: return "NOT_SIGNED_IN"
        case .parentalControlsBlocked, .gameUnrecognized, .notSupported: return "RESTRICTED"
        default: return "UNAVAILABLE"
        }
    }
}

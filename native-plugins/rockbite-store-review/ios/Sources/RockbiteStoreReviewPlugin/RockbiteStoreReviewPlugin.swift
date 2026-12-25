import Capacitor
import StoreKit
import UIKit

/// StoreKit's review prompt for Get Them Out. src/platform/store-review/StoreReviewService.ts decides
/// whether to ask; iOS applies its own quota (at most 3 prompts per 365 days in App Store builds)
/// and never says whether the prompt was shown, so the call resolves as soon as it is handed over.
/// Debug builds always show the prompt; TestFlight never does (docs/platform/store-review.md).
@objc(RockbiteStoreReviewPlugin)
public class RockbiteStoreReviewPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RockbiteStoreReviewPlugin"
    public let jsName = "RockbiteStoreReview"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise)
    ]

    @objc func requestReview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let scene = self.foregroundScene() else {
                call.reject("No foreground window scene for the review prompt.", "NO_SCENE")
                return
            }
            if #available(iOS 16.0, *) {
                AppStore.requestReview(in: scene)
            } else {
                SKStoreReviewController.requestReview(in: scene)
            }
            call.resolve()
        }
    }

    @MainActor
    private func foregroundScene() -> UIWindowScene? {
        if let scene = bridge?.viewController?.view.window?.windowScene, scene.activationState == .foregroundActive {
            return scene
        }
        return UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
    }
}

import Capacitor
import UIKit

/// Short taps from the Taptic Engine for the game controls. src/platform/haptics decides when
/// and how hard; iOS itself stays silent when System Haptics is switched off or the device has
/// no Taptic Engine. See docs/platform/haptics.md.
@objc(RockbiteHapticsPlugin)
public class RockbiteHapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RockbiteHapticsPlugin"
    public let jsName = "RockbiteHaptics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pulse", returnType: CAPPluginReturnPromise)
    ]

    private static let styles: [String: UIImpactFeedbackGenerator.FeedbackStyle] = [
        "soft": .soft, "crisp": .rigid, "thud": .medium
    ]
    /// One generator per style, kept and re-prepared so a run of ticks has no start-up lag.
    /// Main thread only.
    private var generators: [String: UIImpactFeedbackGenerator] = [:]

    @objc func pulse(_ call: CAPPluginCall) {
        let name = call.getString("style") ?? ""
        guard let style = Self.styles[name] else {
            call.reject("Unknown haptic style: \(name)", "UNKNOWN_STYLE")
            return
        }
        let strength = CGFloat(min(1, max(0, call.getDouble("strength") ?? 1)))
        DispatchQueue.main.async {
            let generator = self.generators[name] ?? UIImpactFeedbackGenerator(style: style)
            self.generators[name] = generator
            generator.impactOccurred(intensity: strength)
            generator.prepare()
        }
        call.resolve()
    }
}

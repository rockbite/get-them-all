import AVFoundation
import Capacitor
import UIKit

/// Game audio mixes politely: `.ambient` follows the silent switch and never stops the player's
/// own music or podcast. Capacitor loads every registered plugin when the bridge starts, so the
/// category is set before the page plays anything; it is applied again when an interruption
/// (call, Siri, alarm) ends, when the media server restarts, and when the app becomes active,
/// because WebKit and other SDKs may have changed it meanwhile.
/// JS side: src/audio/AmbientAudioSession.ts asks WebKit for the same category.
@objc(RockbiteAudioSessionPlugin)
public class RockbiteAudioSessionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RockbiteAudioSessionPlugin"
    public let jsName = "RockbiteAudioSession"
    public let pluginMethods: [CAPPluginMethod] = []

    override public func load() {
        applyAmbientSession()
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(audioInterrupted(_:)),
                           name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(self, selector: #selector(reapply),
                           name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        center.addObserver(self, selector: #selector(reapply),
                           name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc private func reapply() {
        applyAmbientSession()
    }

    @objc private func audioInterrupted(_ notification: Notification) {
        guard let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              AVAudioSession.InterruptionType(rawValue: raw) == .ended else { return }
        // WebKit resumes its own audio contexts once the session is active again.
        applyAmbientSession()
    }

    private func applyAmbientSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            if session.category != .ambient || session.mode != .default {
                try session.setCategory(.ambient, mode: .default, options: [])
            }
            try session.setActive(true)
        } catch {
            // Not fatal: the game still runs, only the mixing policy may fall back to WebKit's.
            CAPLog.print("RockbiteAudioSession: could not apply the ambient session: \(error.localizedDescription)")
        }
    }
}

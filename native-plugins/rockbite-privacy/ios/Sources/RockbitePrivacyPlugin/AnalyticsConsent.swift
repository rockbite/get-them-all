/// Usercentrics service decisions are independent. A missing service only defaults to
/// granted when the ruleset explicitly exempts the player's region.
struct AnalyticsConsent {
    static let denied = AnalyticsConsent(exempt: false, analytics: false, advertising: false, appLovin: false)

    let exempt: Bool
    let analytics: Bool?
    let advertising: Bool?
    let appLovin: Bool?

    var analyticsAllowed: Bool { analytics ?? exempt }

    func personalizedAdsAllowed(_ purposes: String) -> Bool {
        if appLovin == false { return false }
        if exempt { return true }
        guard !purposes.isEmpty else { return appLovin ?? advertising ?? false }
        // IAB purposes 1, 3 and 4 cover device access, profile creation and personalized ads.
        let bits = Array(purposes)
        return bits.count >= 4 && bits.allSatisfy { $0 == "0" || $0 == "1" }
            && bits[0] == "1" && bits[2] == "1" && bits[3] == "1"
    }
}

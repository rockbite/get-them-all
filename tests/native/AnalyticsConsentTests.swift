@main
enum AnalyticsConsentTests {
    static func main() {
        let tcf = AnalyticsConsent(exempt: false, analytics: true, advertising: false, appLovin: nil)
        precondition(tcf.analyticsAllowed)
        precondition(tcf.personalizedAdsAllowed("1011"))
        for purposes in ["", "101", "0011", "1001", "1010", "1x11"] {
            precondition(!tcf.personalizedAdsAllowed(purposes))
        }

        let veto = AnalyticsConsent(exempt: false, analytics: nil, advertising: true, appLovin: false)
        precondition(!veto.analyticsAllowed && !veto.personalizedAdsAllowed("1111"))
        precondition(!veto.personalizedAdsAllowed(""))
        let granted = AnalyticsConsent(exempt: false, analytics: false, advertising: nil, appLovin: true)
        precondition(granted.personalizedAdsAllowed("") && !granted.personalizedAdsAllowed("1001"))
        let regional = AnalyticsConsent(exempt: true, analytics: nil, advertising: nil, appLovin: nil)
        precondition(regional.analyticsAllowed && regional.personalizedAdsAllowed(""))
        let withdrawn = AnalyticsConsent(exempt: true, analytics: false, advertising: false, appLovin: false)
        precondition(!withdrawn.analyticsAllowed && !withdrawn.personalizedAdsAllowed(""))
        precondition(!AnalyticsConsent.denied.personalizedAdsAllowed("1111"))
    }
}

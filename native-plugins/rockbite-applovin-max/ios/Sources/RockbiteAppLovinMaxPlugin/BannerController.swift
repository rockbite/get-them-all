import AppLovinSDK
import UIKit

private final class BannerSlot: UIView {
    var onLayout: (() -> Void)?
    override func layoutSubviews() {
        super.layoutSubviews()
        onLayout?()
    }

    // The system inset below the creative belongs to the game shell.
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hit = super.hitTest(point, with: event)
        return hit === self ? nil : hit
    }
}

/**
 * One bottom banner over the WebView, pinned to the safe area so it clears the home indicator. It is
 * visible only while JS wants it and an ad has loaded, and reports the covered height (CSS px =
 * points, including the inset below it) as "bannerState" so the game UI can inset.
 */
final class BannerController: NSObject, MAAdViewAdDelegate, MAAdRevenueDelegate {
    private let emit: (String, [String: Any]) -> Void
    private let revenue: (MAAd, [String: Any]) -> Void
    private var view: MAAdView?
    private var slot: BannerSlot?
    private var retry: DispatchWorkItem?
    private var retrySeconds = 2
    private var wanted = false
    private var loaded = false
    private var opportunityNumber: Int?
    private var pendingPresentation: [String: Any]?
    private let impressions = NSMapTable<NSObject, NSDictionary>.weakToStrongObjects()
    private var reportedHeight: CGFloat = -1

    init(emit: @escaping (String, [String: Any]) -> Void, revenue: @escaping (MAAd, [String: Any]) -> Void) {
        self.emit = emit
        self.revenue = revenue
    }

    func create(in host: UIView, adUnitId: String, placement: String, opportunityNumber: Int?) {
        destroy()
        self.opportunityNumber = opportunityNumber
        let tablet = UIDevice.current.userInterfaceIdiom == .pad
        let banner = MAAdView(adUnitIdentifier: adUnitId, adFormat: tablet ? MAAdFormat.leader : MAAdFormat.banner)
        banner.delegate = self
        banner.revenueDelegate = self
        banner.placement = placement
        banner.setExtraParameterForKey("adaptive_banner", value: "false")
        banner.setExtraParameterForKey("allow_pause_auto_refresh_immediately", value: "true")
        banner.backgroundColor = .black
        banner.isHidden = true
        banner.translatesAutoresizingMaskIntoConstraints = false
        let slot = BannerSlot()
        slot.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(slot)
        slot.addSubview(banner)
        NSLayoutConstraint.activate([
            slot.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            slot.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            slot.bottomAnchor.constraint(equalTo: host.bottomAnchor),
            slot.topAnchor.constraint(equalTo: banner.topAnchor),
            banner.leadingAnchor.constraint(equalTo: slot.leadingAnchor),
            banner.trailingAnchor.constraint(equalTo: slot.trailingAnchor),
            banner.bottomAnchor.constraint(equalTo: host.safeAreaLayoutGuide.bottomAnchor),
            banner.heightAnchor.constraint(equalToConstant: tablet ? 90 : 50)
        ])
        self.slot = slot
        slot.onLayout = { [weak self] in self?.reportBounds() }
        view = banner
        banner.stopAutoRefresh()
        banner.loadAd()
    }

    func show() { wanted = true; update() }

    func hide() { wanted = false; update() }

    func destroy() {
        wanted = false
        loaded = false
        pendingPresentation = nil
        retry?.cancel()
        retry = nil
        retrySeconds = 2
        view?.stopAutoRefresh()
        view?.revenueDelegate = nil
        view?.delegate = nil
        view?.removeFromSuperview()
        slot?.removeFromSuperview()
        slot = nil
        view = nil
        report(visible: false, height: 0)
    }

    private func update() {
        guard let banner = view else { report(visible: false, height: 0); return }
        let visible = wanted && loaded
        banner.isHidden = !visible
        if visible {
            if let presentation = pendingPresentation {
                emit("bannerPresented", presentation)
                pendingPresentation = nil
            }
            banner.startAutoRefresh()
            slot?.superview?.layoutIfNeeded()
            reportBounds()
        } else {
            banner.stopAutoRefresh()
            report(visible: false, height: 0)
        }
    }

    private func reportBounds() {
        if wanted && loaded, let height = slot?.bounds.height, height > 0 {
            report(visible: true, height: height)
        }
    }

    private func report(visible: Bool, height: CGFloat) {
        guard height != reportedHeight else { return }
        reportedHeight = height
        emit("bannerState", ["visible": visible, "height": Double(height)])
    }

    func didLoad(_ ad: MAAd) {
        guard view != nil else { return }
        retry?.cancel()
        retrySeconds = 2
        loaded = true
        pendingPresentation = impression(ad)
        update()
    }
    private func impression(_ ad: MAAd) -> [String: Any] {
        // The waterfall winner identifies the same fill even if a delegate receives another ad wrapper.
        let keys: [NSObject] = [ad, ad.waterfall, ad.waterfall.loadedAd].compactMap { $0 }
        let existing = keys.lazy.compactMap { self.impressions.object(forKey: $0) }.first
        var data = existing as? [String: Any] ?? ["id": UUID().uuidString, "placement": ad.placement ?? ""]
        if existing == nil, let opportunityNumber { data["opportunityNumber"] = opportunityNumber }
        for key in keys { impressions.setObject(data as NSDictionary, forKey: key) }
        return data
    }
    private func retryFirstFill() {
        guard !loaded, let banner = view else { return }
        retry?.cancel()
        let work = DispatchWorkItem { [weak self, weak banner] in
            guard let self, let banner, self.view === banner, self.wanted, !self.loaded else { return }
            banner.loadAd()
        }
        retry = work
        DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(retrySeconds), execute: work)
        retrySeconds = min(64, 2 * retrySeconds)
    }
    func didFailToLoadAd(forAdUnitIdentifier adUnitIdentifier: String, withError error: MAError) { retryFirstFill() }
    func didDisplay(_ ad: MAAd) {}
    func didHide(_ ad: MAAd) {}
    func didClick(_ ad: MAAd) {}
    func didFail(toDisplay ad: MAAd, withError error: MAError) {
        loaded = false
        update()
        retryFirstFill()
    }
    func didExpand(_ ad: MAAd) {}
    func didCollapse(_ ad: MAAd) {}
    func didPayRevenue(for ad: MAAd) { revenue(ad, impression(ad)) }
}

import Foundation

@MainActor
final class StoreKitTransactionFinisher {
    struct Unfinished {
        let recordPurchase: (() -> Void)?
        let finish: () async -> Void
    }

    private let defaults: UserDefaults
    private var finishing: [String: Task<Bool, Never>] = [:]

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    // True only for the caller that finishes the StoreKit transaction.
    func finish(_ id: String, lookup: @escaping () async -> Unfinished?) async -> Bool {
        if let pending = finishing[id] {
            _ = await pending.value
            return false
        }
        let operation = Task {
            let marker = "getthemout.ga4.finishing." + id
            guard let transaction = await lookup() else {
                // StoreKit may have already finished before the previous process cleared the marker.
                defaults.removeObject(forKey: marker)
                return false
            }
            if let record = transaction.recordPurchase, !defaults.bool(forKey: marker) {
                // StoreKit can redeliver an unfinished transaction after the process exits.
                defaults.set(true, forKey: marker)
                record()
            }
            await transaction.finish()
            defaults.removeObject(forKey: marker)
            return true
        }
        finishing[id] = operation
        let found = await operation.value
        finishing[id] = nil
        return found
    }
}

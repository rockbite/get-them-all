import Capacitor
import FirebaseAnalytics
import Foundation
import StoreKit

/// StoreKit 2 consumables. Nothing here finishes a transaction on its own: the web client sends
/// the transaction id to the Rockbite purchase validator, saves the coins, then calls
/// `finishTransaction`. Unfinished transactions are recovered at startup and on resume.
@objc(RockbiteStoreKitPlugin)
public class RockbiteStoreKitPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RockbiteStoreKitPlugin"
    public let jsName = "RockbiteStoreKit"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchaseProduct", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "queryUnfinishedTransactions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restorePurchases", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finishTransaction", returnType: CAPPluginReturnPromise)
    ]
    private var productCache: [String: Product] = [:]
    private var updatesTask: Task<Void, Never>?
    @MainActor private static let finisher = StoreKitTransactionFinisher()

    override public func load() {
        updatesTask?.cancel()
        // Ask to Buy approvals, interrupted purchases and purchases made on another device
        // arrive here. They are announced, not finished; the client validates first.
        updatesTask = Task { [weak self] in
            for await verification in Transaction.updates {
                guard let self, !Task.isCancelled else { return }
                guard case .verified(let transaction) = verification else {
                    NSLog("RockbiteStoreKit ignored an unverified transaction update.")
                    continue
                }
                self.notifyListeners(
                    "purchasesUpdated",
                    data: ["purchases": [self.transactionJson(transaction, jws: verification.jwsRepresentation)]],
                    // Transaction.unfinished is the authoritative recovery source; do not retain JWS.
                    retainUntilConsumed: false
                )
            }
        }
    }

    deinit {
        updatesTask?.cancel()
    }

    @objc func getProducts(_ call: CAPPluginCall) {
        let productIds = normalizedProductIds(call.getArray("productIds", String.self))
        if productIds.isEmpty {
            call.reject("productIds is required.", "PRODUCT_IDS_REQUIRED")
            return
        }
        Task { @MainActor in
            do {
                let products = try await Product.products(for: productIds)
                for product in products { self.productCache[product.id] = product }
                let byId = Dictionary(uniqueKeysWithValues: products.map { ($0.id, $0) })
                call.resolve(["products": productIds.compactMap { byId[$0] }.map { self.productJson($0) }])
            } catch {
                call.reject("Failed to fetch App Store products.", "PRODUCT_FETCH_FAILED")
            }
        }
    }

    @objc func purchaseProduct(_ call: CAPPluginCall) {
        let productId = (call.getString("productId") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if productId.isEmpty {
            call.reject("productId is required.", "PRODUCT_ID_REQUIRED")
            return
        }
        let rawToken = (call.getString("appAccountToken") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard let appAccountToken = UUID(uuidString: rawToken),
              appAccountToken.uuidString.lowercased() == rawToken.lowercased()
        else {
            call.reject("appAccountToken must be the canonical purchase account UUID.", "ACCOUNT_BINDING_REQUIRED")
            return
        }
        Task { @MainActor in
            do {
                var product = self.productCache[productId]
                if product == nil {
                    product = try await Product.products(for: [productId]).first
                    if let product { self.productCache[product.id] = product }
                }
                guard let product, product.id == productId else {
                    call.reject("App Store product \"\(productId)\" was not found.", "PRODUCT_NOT_FOUND")
                    return
                }
                let result = try await product.purchase(options: [.appAccountToken(appAccountToken)])
                switch result {
                case .success(let verification):
                    guard case .verified(let transaction) = verification else {
                        call.reject("The App Store could not verify this purchase.", "UNVERIFIED")
                        return
                    }
                    call.resolve(["purchase": self.transactionJson(transaction, jws: verification.jwsRepresentation)])
                case .pending:
                    call.reject("The App Store purchase is waiting for approval.", "PENDING")
                case .userCancelled:
                    call.reject("The App Store purchase was cancelled.", "USER_CANCELED")
                @unknown default:
                    call.reject("The App Store returned an unknown purchase result.", "PURCHASE_FAILED")
                }
            } catch {
                // StoreKit errors can carry transaction details; keep the result to a stable code.
                call.reject("App Store purchase failed.", "PURCHASE_FAILED")
            }
        }
    }

    @objc func queryUnfinishedTransactions(_ call: CAPPluginCall) {
        Task {
            var purchases: [[String: Any]] = []
            var seen = Set<UInt64>()
            for await result in Transaction.unfinished {
                guard case .verified(let transaction) = result else {
                    NSLog("RockbiteStoreKit ignored an unverified unfinished transaction.")
                    continue
                }
                seen.insert(transaction.id)
                purchases.append(self.transactionJson(transaction, jws: result.jwsRepresentation))
            }
            // Finished non-consumables remain restorable; consumables never regrant here.
            for await result in Transaction.currentEntitlements {
                guard case .verified(let transaction) = result,
                      transaction.productType == .nonConsumable,
                      transaction.revocationDate == nil,
                      !seen.contains(transaction.id) else { continue }
                purchases.append(self.transactionJson(transaction, jws: result.jwsRepresentation, restored: true))
            }
            call.resolve(["purchases": purchases])
        }
    }

    @objc func restorePurchases(_ call: CAPPluginCall) {
        Task { @MainActor in
            do { try await AppStore.sync(); call.resolve() }
            catch { call.reject("Could not restore purchases.", "RESTORE_FAILED") }
        }
    }

    @objc func finishTransaction(_ call: CAPPluginCall) {
        let transactionId = (call.getString("transactionId") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if transactionId.isEmpty {
            call.reject("transactionId is required.", "TRANSACTION_ID_REQUIRED")
            return
        }
        Task { @MainActor in
            let found = await Self.finisher.finish(transactionId) {
                await self.unfinishedTransaction(transactionId)
            }
            call.resolve(["alreadyFinished": !found])
        }
    }

    private func unfinishedTransaction(_ transactionId: String) async -> StoreKitTransactionFinisher.Unfinished? {
        for await result in Transaction.unfinished {
            // The server already validated this id. Preserve the ability to finish even if local
            // verification fails, but only submit verified purchases (never refunds or restores).
            let transaction = result.unsafePayloadValue
            guard String(transaction.id) == transactionId else { continue }
            let recordPurchase: (() -> Void)?
            if case .verified(let verified) = result, verified.revocationDate == nil,
               verified.ownershipType == .purchased {
                recordPurchase = { Analytics.logTransaction(verified) }
            } else {
                recordPurchase = nil
            }
            return .init(recordPurchase: recordPurchase, finish: { await transaction.finish() })
        }
        return nil
    }

    private func productJson(_ product: Product) -> [String: Any] {
        let price = NSDecimalNumber(decimal: product.price)
        return [
            "productId": product.id,
            "title": product.displayName,
            "description": product.description,
            "priceFormatted": product.displayPrice,
            "priceAmountMicros": price.multiplying(by: NSDecimalNumber(value: 1_000_000)).int64Value,
            "currencyCode": product.priceFormatStyle.currencyCode
        ]
    }

    private func transactionJson(_ transaction: Transaction, jws: String, restored: Bool = false) -> [String: Any] {
        var json: [String: Any] = [
            "productId": transaction.productID,
            "transactionId": String(transaction.id),
            "signedTransactionInfo": jws,
            "revoked": transaction.revocationDate != nil
        ]
        if restored { json["restored"] = true }
        if let token = transaction.appAccountToken { json["appAccountToken"] = token.uuidString.lowercased() }
        if #available(iOS 16.0, *) {
            json["environment"] = transaction.environment.rawValue
        }
        return json
    }
}

private func normalizedProductIds(_ productIds: [String]?) -> [String] {
    var seen = Set<String>()
    var normalized: [String] = []
    for raw in productIds ?? [] {
        let productId = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if productId.isEmpty || seen.contains(productId) { continue }
        seen.insert(productId)
        normalized.append(productId)
    }
    return normalized
}

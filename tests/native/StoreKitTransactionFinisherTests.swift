import Foundation

@main
enum StoreKitTransactionFinisherTests {
    @MainActor static func main() async {
        let suite = "storekit-finisher-test." + UUID().uuidString
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let finisher = StoreKitTransactionFinisher(defaults: defaults)

        var events: [String] = []
        let enteredFinish = Gate()
        let allowFinish = Gate()
        let original = Task {
            await finisher.finish("101") {
                .init(recordPurchase: { events.append("purchase") }, finish: {
                    events.append("finish")
                    enteredFinish.open()
                    await allowFinish.wait()
                })
            }
        }
        await enteredFinish.wait()
        precondition(events == ["purchase", "finish"])

        // A second caller reaches the same transaction while the first is suspended in finish().
        let enteredDuplicate = Gate()
        let duplicate = Task {
            enteredDuplicate.open()
            return await finisher.finish("101") {
                fatalError("Concurrent calls must share the in-flight finish")
            }
        }
        await enteredDuplicate.wait()

        // Simulate the app being terminated before StoreKit acknowledged finish. A fresh owner
        // sees that StoreKit redelivered the transaction and reads the same persisted marker.
        let restarted = StoreKitTransactionFinisher(defaults: UserDefaults(suiteName: suite)!)
        let redelivered = await restarted.finish("101") {
            .init(recordPurchase: { fatalError("A redelivered purchase was counted twice") },
                  finish: { events.append("finish after restart") })
        }
        allowFinish.open()
        let completed = await original.value
        let completedTwice = await duplicate.value
        precondition(redelivered && completed && !completedTwice)
        precondition(events == ["purchase", "finish", "finish after restart"])
        precondition(defaults.persistentDomain(forName: suite)?.isEmpty != false)

        // Already-finished entitlements have no unfinished transaction. Server-validated
        // transactions without a locally verified purchase can finish without logging revenue.
        let restored = await finisher.finish("101") { nil }
        let closed = await finisher.finish("102") {
            .init(recordPurchase: nil, finish: { events.append("finish only") })
        }
        precondition(!restored && closed && events.last == "finish only")
    }

    @MainActor private final class Gate {
        private var opened = false
        private var waiter: CheckedContinuation<Void, Never>?

        func wait() async {
            if !opened { await withCheckedContinuation { waiter = $0 } }
        }

        func open() {
            opened = true
            waiter?.resume()
            waiter = nil
        }
    }
}

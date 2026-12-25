import Capacitor
import UIKit
import Darwin

@objc(RockbiteDeviceCountryPlugin)
public class RockbiteDeviceCountryPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RockbiteDeviceCountryPlugin"
    public let jsName = "RockbiteDeviceCountry"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getDeviceInfo", returnType: CAPPluginReturnPromise)
    ]

    @objc func getDeviceInfo(_ call: CAPPluginCall) {
        var system = utsname()
        uname(&system)
        let capacity = MemoryLayout.size(ofValue: system.machine)
        let model = withUnsafePointer(to: &system.machine) { pointer in
            pointer.withMemoryRebound(to: CChar.self, capacity: capacity) {
                String(cString: $0)
            }
        }
        call.resolve(["deviceModel": model, "osVersion": "iOS " + UIDevice.current.systemVersion])
    }
}

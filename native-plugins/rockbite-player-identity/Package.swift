// swift-tools-version: 5.9
import PackageDescription
let package = Package(
    name: "RockbiteCapacitorPlayerIdentity",
    platforms: [.iOS(.v15)],
    products: [.library(name: "RockbiteCapacitorPlayerIdentity", targets: ["RockbitePlayerIdentityPlugin"])],
    dependencies: [.package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.0")],
    targets: [.target(name: "RockbitePlayerIdentityPlugin", dependencies: [
        .product(name: "Capacitor", package: "capacitor-swift-pm"),
        .product(name: "Cordova", package: "capacitor-swift-pm")
    ], path: "ios/Sources/RockbitePlayerIdentityPlugin")]
)

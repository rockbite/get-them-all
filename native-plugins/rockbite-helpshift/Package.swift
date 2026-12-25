// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "RockbiteCapacitorHelpshift",
    platforms: [.iOS(.v15)],
    products: [.library(name: "RockbiteCapacitorHelpshift", targets: ["RockbiteHelpshift"])],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.0"),
        .package(url: "https://github.com/helpshift/HelpshiftX.git", exact: "10.6.0")
    ],
    targets: [
        .target(name: "RockbiteHelpshift", dependencies: [
            .product(name: "Capacitor", package: "capacitor-swift-pm"),
            .product(name: "Cordova", package: "capacitor-swift-pm"),
            .product(name: "HelpshiftX", package: "HelpshiftX")
        ], path: "ios/Sources")
    ]
)

// swift-tools-version: 5.9
import PackageDescription

// The package and product name must equal Capacitor's name for "@rockbite/capacitor-storekit"
// ("RockbiteCapacitorStorekit"); `npx cap sync` writes that name into CapApp-SPM/Package.swift.
let package = Package(
    name: "RockbiteCapacitorStorekit",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "RockbiteCapacitorStorekit",
            targets: ["RockbiteStoreKitPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.0"),
        .package(url: "https://github.com/firebase/firebase-ios-sdk.git", exact: "12.19.3")
    ],
    targets: [
        .target(
            name: "RockbiteStoreKitPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "FirebaseAnalytics", package: "firebase-ios-sdk")
            ],
            path: "ios/Sources/RockbiteStoreKitPlugin")
    ]
)

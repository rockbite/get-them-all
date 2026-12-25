// swift-tools-version: 5.9
import PackageDescription

// Package and product name follow Capacitor's naming of "@rockbite/capacitor-store-review".
let package = Package(
    name: "RockbiteCapacitorStoreReview",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "RockbiteCapacitorStoreReview", targets: ["RockbiteStoreReviewPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.0")
    ],
    targets: [
        .target(
            name: "RockbiteStoreReviewPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/RockbiteStoreReviewPlugin")
    ]
)

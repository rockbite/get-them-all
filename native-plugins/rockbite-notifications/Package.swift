// swift-tools-version: 5.9
import PackageDescription

// Package and product name are what `cap sync` derives from "@rockbite/capacitor-notifications".
let package = Package(
    name: "RockbiteCapacitorNotifications",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "RockbiteCapacitorNotifications",
            targets: ["RockbiteNotificationsPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.0"),
        // FCM on iOS: turns the APNs device token into an FCM registration token.
        .package(url: "https://github.com/firebase/firebase-ios-sdk.git", exact: "12.19.3")
    ],
    targets: [
        .target(
            name: "RockbiteNotificationsPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "FirebaseMessaging", package: "firebase-ios-sdk")
            ],
            path: "ios/Sources/RockbiteNotificationsPlugin")
    ]
)

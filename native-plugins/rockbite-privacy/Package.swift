// swift-tools-version: 5.9
import PackageDescription

// Package and product name follow Capacitor's naming of "@rockbite/capacitor-privacy".
let package = Package(
    name: "RockbiteCapacitorPrivacy",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "RockbiteCapacitorPrivacy", targets: ["RockbitePrivacyPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.0"),
        .package(url: "https://github.com/firebase/firebase-ios-sdk.git", exact: "12.19.3"),
        .package(url: "https://bitbucket.org/usercentricscode/usercentrics-spm-sdk", exact: "2.36.0"),
        .package(url: "https://bitbucket.org/usercentricscode/usercentrics-spm-ui", exact: "2.36.0")
    ],
    targets: [
        .target(
            name: "RockbitePrivacyPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "FirebaseCore", package: "firebase-ios-sdk"),
                .product(name: "FirebaseAnalytics", package: "firebase-ios-sdk"),
                .product(name: "Usercentrics", package: "usercentrics-spm-sdk"),
                .product(name: "UsercentricsUI", package: "usercentrics-spm-ui")
            ],
            path: "ios/Sources/RockbitePrivacyPlugin")
    ]
)

// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "RockbiteCapacitorFirebaseIdentity",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "RockbiteCapacitorFirebaseIdentity", targets: ["RockbiteFirebaseIdentityPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.0"),
        // Keep this exact pin in sync with RockbiteCapacitorNotifications.
        .package(url: "https://github.com/firebase/firebase-ios-sdk.git", exact: "12.19.3"),
        .package(url: "https://github.com/google/GoogleSignIn-iOS.git", exact: "9.0.0"),
        .package(url: "https://github.com/facebook/facebook-ios-sdk.git", exact: "18.0.0")
    ],
    targets: [
        .target(
            name: "RockbiteFirebaseIdentityPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "FirebaseCore", package: "firebase-ios-sdk"),
                .product(name: "FirebaseAuth", package: "firebase-ios-sdk"),
                .product(name: "GoogleSignIn", package: "GoogleSignIn-iOS"),
                .product(name: "FacebookCore", package: "facebook-ios-sdk"),
                .product(name: "FacebookLogin", package: "facebook-ios-sdk")
            ],
            path: "ios/Sources/RockbiteFirebaseIdentityPlugin")
    ]
)

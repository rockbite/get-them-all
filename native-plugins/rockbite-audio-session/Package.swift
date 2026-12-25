// swift-tools-version: 5.9
import PackageDescription

// Package and product name are what `cap sync` derives from "@rockbite/capacitor-audio-session".
let package = Package(
    name: "RockbiteCapacitorAudioSession",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "RockbiteCapacitorAudioSession",
            targets: ["RockbiteAudioSessionPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.0")
    ],
    targets: [
        .target(
            name: "RockbiteAudioSessionPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/RockbiteAudioSessionPlugin")
    ]
)

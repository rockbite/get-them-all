// swift-tools-version: 5.9
import PackageDescription

// DO NOT MODIFY THIS FILE - managed by Capacitor CLI commands
let package = Package(
    name: "CapApp-SPM",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "CapApp-SPM",
            targets: ["CapApp-SPM"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.0"),
        .package(name: "CapacitorApp", path: "../../../node_modules/@capacitor/app"),
        .package(name: "CapacitorLocalNotifications", path: "../../../node_modules/@capacitor/local-notifications"),
        .package(name: "CapacitorPushNotifications", path: "../../../node_modules/@capacitor/push-notifications"),
        .package(name: "CapacitorSplashScreen", path: "../../../node_modules/@capacitor/splash-screen"),
        .package(name: "AppsflyerCapacitorPlugin", path: "../../../node_modules/appsflyer-capacitor-plugin"),
        .package(name: "CapawesomeCapacitorLiveUpdate", path: "../../../node_modules/@capawesome/capacitor-live-update"),
        .package(name: "RockbiteCapacitorApplovinMax", path: "../../../native-plugins/rockbite-applovin-max"),
        .package(name: "RockbiteCapacitorPrivacy", path: "../../../native-plugins/rockbite-privacy"),
        .package(name: "RockbiteCapacitorStorekit", path: "../../../native-plugins/rockbite-storekit"),
        .package(name: "RockbiteCapacitorNotifications", path: "../../../native-plugins/rockbite-notifications"),
        .package(name: "RockbiteCapacitorAudioSession", path: "../../../native-plugins/rockbite-audio-session"),
        .package(name: "RockbiteCapacitorHelpshift", path: "../../../native-plugins/rockbite-helpshift"),
        .package(name: "RockbiteCapacitorStoreReview", path: "../../../native-plugins/rockbite-store-review"),
        .package(name: "RockbiteCapacitorHaptics", path: "../../../native-plugins/rockbite-haptics"),
        .package(name: "RockbiteCapacitorFirebaseIdentity", path: "../../../native-plugins/rockbite-firebase-identity"),
        .package(name: "RockbiteCapacitorSecureStore", path: "../../../native-plugins/rockbite-secure-store"),
        .package(name: "RockbiteCapacitorDeviceCountry", path: "../../../native-plugins/rockbite-device-country"),
        .package(name: "RockbiteCapacitorPlayerIdentity", path: "../../../native-plugins/rockbite-player-identity"),
        .package(name: "CapacitorFilesystem", path: "../../../node_modules/@capacitor/filesystem"),
        .package(name: "CapacitorShare", path: "../../../node_modules/@capacitor/share")
    ],
    targets: [
        .target(
            name: "CapApp-SPM",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "CapacitorApp", package: "CapacitorApp"),
                .product(name: "CapacitorLocalNotifications", package: "CapacitorLocalNotifications"),
                .product(name: "CapacitorPushNotifications", package: "CapacitorPushNotifications"),
                .product(name: "CapacitorSplashScreen", package: "CapacitorSplashScreen"),
                .product(name: "AppsflyerCapacitorPlugin", package: "AppsflyerCapacitorPlugin"),
                .product(name: "CapawesomeCapacitorLiveUpdate", package: "CapawesomeCapacitorLiveUpdate"),
                .product(name: "RockbiteCapacitorApplovinMax", package: "RockbiteCapacitorApplovinMax"),
                .product(name: "RockbiteCapacitorPrivacy", package: "RockbiteCapacitorPrivacy"),
                .product(name: "RockbiteCapacitorStorekit", package: "RockbiteCapacitorStorekit"),
                .product(name: "RockbiteCapacitorNotifications", package: "RockbiteCapacitorNotifications"),
                .product(name: "RockbiteCapacitorAudioSession", package: "RockbiteCapacitorAudioSession"),
                .product(name: "RockbiteCapacitorHelpshift", package: "RockbiteCapacitorHelpshift"),
                .product(name: "RockbiteCapacitorStoreReview", package: "RockbiteCapacitorStoreReview"),
                .product(name: "RockbiteCapacitorHaptics", package: "RockbiteCapacitorHaptics"),
                .product(name: "RockbiteCapacitorFirebaseIdentity", package: "RockbiteCapacitorFirebaseIdentity"),
                .product(name: "RockbiteCapacitorSecureStore", package: "RockbiteCapacitorSecureStore"),
                .product(name: "RockbiteCapacitorDeviceCountry", package: "RockbiteCapacitorDeviceCountry"),
                .product(name: "RockbiteCapacitorPlayerIdentity", package: "RockbiteCapacitorPlayerIdentity"),
                .product(name: "CapacitorFilesystem", package: "CapacitorFilesystem"),
                .product(name: "CapacitorShare", package: "CapacitorShare")
            ]
        )
    ]
)

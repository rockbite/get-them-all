// swift-tools-version: 5.9
import PackageDescription

// Package and product name follow Capacitor's naming of "@rockbite/capacitor-applovin-max".
let package = Package(
    name: "RockbiteCapacitorApplovinMax",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "RockbiteCapacitorApplovinMax", targets: ["RockbiteAppLovinMaxPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.4.0"),
        .package(url: "https://github.com/firebase/firebase-ios-sdk.git", exact: "12.19.3"),
        // Keep in step with com.applovin:applovin-sdk in android/build.gradle.
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package.git", exact: "13.6.4"),
        // MAX mediation adapters (each needs MAX 13.0.0+). AppLovin tags them as one number:
        // 13120000.0.0 is adapter 13.12.0.0 (Google Mobile Ads 13.12.0, Google bidding + AdMob; needs
        // Info.plist GADApplicationIdentifier), 6220100.0.0 is adapter 6.22.1.0 (Meta Audience Network 6.22.1).
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-Google.git", exact: "13120000.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-Meta.git", exact: "6220100.0.0"),
        // AQ's remaining networks, using AppLovin's encoded release tags. Each supports MAX 13.6.4.
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-Mintegral.git", exact: "802000000.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-Moloco.git", exact: "4130100.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-InMobi.git", exact: "11060000.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-UnityAds.git", exact: "4220000.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-Liftoff.git", exact: "7080100.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-IronSource.git", exact: "908000000.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-Pangle.git", exact: "805000500.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-Fyber.git", exact: "8050300.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-Yandex.git", exact: "8080000.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-BidMachine.git", exact: "308030000.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-Ogury.git", exact: "5040000.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-Chartboost.git", exact: "9140200.0.0"),
        .package(url: "https://github.com/AppLovin/AppLovin-MAX-Swift-Package-BigoAds.git", exact: "6020000.0.0"),
        // Same version the Meta adapter pins; MetaPrivacy.swift sets Meta's own privacy flags.
        .package(url: "https://github.com/facebook/FBAudienceNetwork.git", exact: "6.22.1")
    ],
    targets: [
        .target(
            name: "RockbiteAppLovinMaxPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "FirebaseAnalytics", package: "firebase-ios-sdk"),
                .product(name: "AppLovinSDK", package: "AppLovin-MAX-Swift-Package"),
                .product(name: "AppLovinMediationGoogleAdapter", package: "AppLovin-MAX-Swift-Package-Google"),
                .product(name: "AppLovinMediationFacebookAdapter", package: "AppLovin-MAX-Swift-Package-Meta"),
                .product(name: "AppLovinMediationMintegralAdapter", package: "AppLovin-MAX-Swift-Package-Mintegral"),
                .product(name: "AppLovinMediationMolocoAdapter", package: "AppLovin-MAX-Swift-Package-Moloco"),
                .product(name: "AppLovinMediationInMobiAdapter", package: "AppLovin-MAX-Swift-Package-InMobi"),
                .product(name: "AppLovinMediationUnityAdsAdapter", package: "AppLovin-MAX-Swift-Package-UnityAds"),
                .product(name: "AppLovinMediationVungleAdapter", package: "AppLovin-MAX-Swift-Package-Liftoff"),
                .product(name: "AppLovinMediationIronSourceAdapter", package: "AppLovin-MAX-Swift-Package-IronSource"),
                .product(name: "AppLovinMediationByteDanceAdapter", package: "AppLovin-MAX-Swift-Package-Pangle"),
                .product(name: "AppLovinMediationFyberAdapter", package: "AppLovin-MAX-Swift-Package-Fyber"),
                .product(name: "AppLovinMediationYandexAdapter", package: "AppLovin-MAX-Swift-Package-Yandex"),
                .product(name: "AppLovinMediationBidMachineAdapter", package: "AppLovin-MAX-Swift-Package-BidMachine"),
                .product(name: "AppLovinMediationOguryPresageAdapter", package: "AppLovin-MAX-Swift-Package-Ogury"),
                .product(name: "AppLovinMediationChartboostAdapter", package: "AppLovin-MAX-Swift-Package-Chartboost"),
                .product(name: "AppLovinMediationBigoAdsAdapter", package: "AppLovin-MAX-Swift-Package-BigoAds"),
                .product(name: "FBAudienceNetwork", package: "FBAudienceNetwork")
            ],
            path: "ios/Sources/RockbiteAppLovinMaxPlugin")
    ]
)

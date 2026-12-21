// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "LifebaseBridge",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(name: "LifebaseBridge"),
        .testTarget(name: "BridgeTests", dependencies: ["LifebaseBridge"])
    ])

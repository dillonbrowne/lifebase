#!/bin/sh
set -eu
cd "$(dirname "$0")"
swift build -c release
app=".build/Lifebase Bridge.app"
mkdir -p "$app/Contents/MacOS"
cp Info.plist "$app/Contents/Info.plist"
cp "$(swift build -c release --show-bin-path)/LifebaseBridge" "$app/Contents/MacOS/"
codesign --force --sign - "$app"
codesign --verify "$app"

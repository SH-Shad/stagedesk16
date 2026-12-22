#!/bin/bash
# Builds Stagedesk16.app next to server.js. Needs Xcode or its command line tools.
set -e
cd "$(dirname "$0")"
APP="../Stagedesk16.app"; A="$APP/Contents"
mkdir -p "$A/MacOS" "$A/Resources"
T="$(mktemp -d)/icon.iconset"; mkdir "$T"
for s in 16 32 128 256; do
  sips -z $s $s ../public/icon-512.png --out "$T/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) ../public/icon-512.png --out "$T/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$T" -o "$A/Resources/icon.icns"
cat > "$A/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.stagedesk.app</string>
<key>CFBundleName</key><string>Stagedesk16</string>
<key>CFBundleExecutable</key><string>Stagedesk16</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSDesktopFolderUsageDescription</key><string>Stagedesk16 runs from its folder, which is on your Desktop.</string>
<key>NSDocumentsFolderUsageDescription</key><string>Stagedesk16 runs from its folder, which is in your Documents.</string>
<key>NSDownloadsFolderUsageDescription</key><string>Stagedesk16 runs from its folder, which is in your Downloads.</string>
<key>NSLocalNetworkUsageDescription</key><string>Stagedesk16 lets your iPad control the desk over your Wi-Fi.</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
P
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macosx13.0" main.swift -o "$A/MacOS/Stagedesk16"
codesign --force --sign - "$APP"

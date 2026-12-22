#!/bin/bash
# Builds "Stagedesk Audio.app" from main.swift. Needs Xcode or its command line tools.
set -e
cd "$(dirname "$0")"
A="Stagedesk Audio.app/Contents"
mkdir -p "$A/MacOS"
cat > "$A/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.stagedesk.audio</string>
<key>CFBundleName</key><string>Stagedesk Audio</string>
<key>CFBundleExecutable</key><string>StagedeskAudio</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>14.4</string>
<key>LSUIElement</key><true/>
<key>NSAudioCaptureUsageDescription</key><string>Stagedesk brings the sound of apps like Spotify or your browser into the mixer.</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
P
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macosx14.4" main.swift -o "$A/MacOS/StagedeskAudio"
codesign --force --sign - "Stagedesk Audio.app"

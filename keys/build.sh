#!/bin/bash
# Builds "Stagedesk Keys.app" from main.swift. Needs Xcode or its command line tools.
# After a rebuild, macOS asks for the Accessibility permission again.
set -e
cd "$(dirname "$0")"
A="Stagedesk Keys.app/Contents"
mkdir -p "$A/MacOS"
cat > "$A/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.stagedesk.keys</string>
<key>CFBundleName</key><string>Stagedesk Keys</string>
<key>CFBundleExecutable</key><string>StagedeskKeys</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><true/>
</dict></plist>
P
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macosx13.0" main.swift -o "$A/MacOS/StagedeskKeys"
codesign --force --sign - "Stagedesk Keys.app"

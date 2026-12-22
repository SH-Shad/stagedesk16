#!/bin/bash
# Double-click to start Stagedesk16 on your Mac.
cd "$(dirname "$0")"
# Use Node.js if it's installed, otherwise Bun.
if command -v node >/dev/null 2>&1; then
  RUNTIME="$(command -v node)"
elif command -v bun >/dev/null 2>&1; then
  RUNTIME="$(command -v bun)"
elif [ -x "$HOME/.bun/bin/bun" ]; then
  RUNTIME="$HOME/.bun/bin/bun"
else
  echo ""
  echo "  Stagedesk16 needs Node.js or Bun, and neither is installed."
  echo "  Get the LTS version of Node.js from https://nodejs.org, install it, then double-click this file again."
  echo ""
  read -n 1 -s -r -p "  Press any key to close."
  exit 1
fi
PORT="${PORT:-8080}"
URL="http://localhost:$PORT"
(
  sleep 1.5
  CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  if [ -x "$CHROME" ]; then
    # Its own Chrome window that acts like an app, and can play sound without an extra click.
    "$CHROME" --user-data-dir="$HOME/.stagedesk-chrome" --app="$URL" --autoplay-policy=no-user-gesture-required --no-first-run >/dev/null 2>&1 &
  else
    open "$URL"
  fi
) &
# caffeinate keeps the Mac awake while the desk runs, so the iPad can always reach it.
exec caffeinate -i "$RUNTIME" server.js

#!/bin/bash
# Double-click this file (or run it) to start Reel without typing any commands.
# It starts the server and opens your browser to it automatically.
cd "$(dirname "$0")"
( sleep 2 && (open http://localhost:4300 2>/dev/null || xdg-open http://localhost:4300 2>/dev/null) ) &
node server.js

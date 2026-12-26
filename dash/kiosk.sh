#!/bin/sh
pkill chromium
# wait (up to 10 s) for it to exit: a new launch would just hand off to the old one
i=0
while pgrep chromium >/dev/null && [ "$i" -lt 10 ]; do sleep 1; i=$((i+1)); done
# no "restore pages" bubble: it would cover the page
exec chromium --kiosk --noerrdialogs --disable-infobars --password-store=basic --hide-crash-restore-bubble http://localhost:8000

#!/bin/sh
pkill chromium
sleep 1
exec chromium --kiosk --noerrdialogs --disable-infobars http://localhost:8000

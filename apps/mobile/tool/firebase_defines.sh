#!/usr/bin/env bash
# Prints the --dart-define flags that give one School app (parent, student, teacher, driver) its
# Firebase settings from config/firebase_testing.json, for push notifications. Prints nothing while
# any value is empty, so the app builds without push (core/push/push_service.dart is a no-op then).
# Usage (from apps/mobile): flutter build apk ... $(tool/firebase_defines.sh parent)
set -euo pipefail
flavor="${1:?usage: tool/firebase_defines.sh parent|student|teacher|driver}"
file="$(dirname "$0")/../config/firebase_testing.json"
project="$(jq -r '.FIREBASE_PROJECT_ID // ""' "$file")"
sender="$(jq -r '.FIREBASE_MESSAGING_SENDER_ID // ""' "$file")"
key="$(jq -r '.FIREBASE_API_KEY // ""' "$file")"
app="$(jq -r --arg f "$flavor" '.FIREBASE_APP_ID[$f] // ""' "$file")"
if [ -z "$project" ] || [ -z "$sender" ] || [ -z "$key" ] || [ -z "$app" ]; then
  echo "push off for $flavor: Firebase settings not filled in" >&2
  exit 0
fi
printf -- '--dart-define=FIREBASE_PROJECT_ID=%s --dart-define=FIREBASE_MESSAGING_SENDER_ID=%s --dart-define=FIREBASE_API_KEY=%s --dart-define=FIREBASE_APP_ID=%s' \
  "$project" "$sender" "$key" "$app"

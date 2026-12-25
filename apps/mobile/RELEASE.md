# Store builds (Parent, Student, Teacher, Driver)

The `android/` and `ios/` folders are in the repository and set up for four apps from one
codebase. Nothing here holds a signing key: store builds need the owner's keys, added on the
machine or CI secret store that builds releases, never in git.

| App | Flavor | Entry point | Android application id | iOS bundle id | Sign-in return scheme |
|-----|--------|-------------|------------------------|---------------|-----------------------|
| Munaxa Parent | `parent` | `lib/main_parent.dart` | `com.munaxa.parent` | `com.munaxa.parent` | `com.munaxa.parent` |
| Munaxa Student | `student` | `lib/main_student.dart` | `com.munaxa.student` | `com.munaxa.student` | `com.munaxa.student` |
| Munaxa Teacher | `teacher` | `lib/main_teacher.dart` | `com.munaxa.teacher` | `com.munaxa.teacher` | `com.munaxa.teacher` |
| Munaxa Driver | `driver` | `lib/main_driver.dart` | `com.munaxa.driver` | not set up yet | `com.munaxa.driver` |

Munaxa Driver shares the bus location only during a trip the driver starts (see
`docs/security/bus-tracking.md`). Only its Android flavor asks for location
(`android/app/src/driver/AndroidManifest.xml`). Its iOS scheme (`Debug-driver`, `Release-driver`,
`Profile-driver`, location usage text and the `location` background mode) is the next iOS step.

## Development builds (no keys needed)

```bash
flutter run --flavor teacher -t lib/main_teacher.dart --dart-define=API_URL=https://<school host>/api/v1 \
  --dart-define=IDENTITY_URL=https://<identity host>
flutter build apk --debug --flavor teacher -t lib/main_teacher.dart
flutter build ios --no-codesign --flavor teacher -t lib/main_teacher.dart   # on a Mac
```

CI builds the Teacher debug APK on every pull request that changes `apps/mobile`, and keeps two
installable Android test files pointed at the Testing School (`munaxa-android-test-apps`, 14 days):
Munaxa Teacher, Munaxa Driver, Munaxa Parent and Munaxa Student, profile builds signed with the debug
key, so they install from a file but can never be uploaded to Google Play.

`IDENTITY_URL` (https only; the app refuses to start with anything else) gives the staff apps their
own sign-in screen: the Munaxa email, password and two-step code are sent to Munaxa Identity there,
and School exchanges the sign-in for its own session (`docs/security/identity-sign-in.md`, "On the
app's own screen"). Without it, they sign in in the browser. Each app has its own launcher icon,
drawn in the platform (`assets/school/app-icons/<app>/`): `node scripts/sync-brand.mjs` copies them
and `python3 tool/school_icons.py` writes the Android flavor and iOS files. The map is Munaxa's own
(`https://maps.munaxa.com`, munaxa-platform `infra/maps`); `--dart-define=MAP_BASE_URL=…` changes
the host.

## Android release (owner step)

1. Create an upload key once (Play App Signing keeps the app signing key):
   `keytool -genkey -v -keystore munaxa-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload`
2. On the build machine, copy `android/key.properties.example` to `android/key.properties` and
   fill it in, or set `MUNAXA_ANDROID_KEYSTORE`, `MUNAXA_ANDROID_KEYSTORE_PASSWORD`,
   `MUNAXA_ANDROID_KEY_ALIAS`, `MUNAXA_ANDROID_KEY_PASSWORD`.
3. `flutter build appbundle --release --flavor teacher -t lib/main_teacher.dart --dart-define=API_URL=…`

Without a key the release build is produced **unsigned** on purpose, so it can never reach a store
signed with a stand-in key.

## iOS release (owner step, on a Mac)

1. Apple Developer account: register the three bundle ids above.
2. In Xcode, open `ios/Runner.xcworkspace`, pick the team under Signing & Capabilities for the
   `Release-teacher` (and parent/student) configurations.
3. `flutter build ipa --flavor teacher -t lib/main_teacher.dart --dart-define=API_URL=…`

The `parent`, `student` and `teacher` schemes and their `Debug-*`, `Release-*`, `Profile-*`
configurations already exist; each sets the bundle id, the display name (`MUNAXA_APP_NAME`) and the
sign-in return scheme (`MUNAXA_SIGN_IN_SCHEME`).

## Sign in with Munaxa in production (owner step, needs the keys first)

Production School accepts only a verified https return address (see
`docs/security/identity-sign-in.md`, "The teacher app"). Once the signing keys exist:

1. Choose a return link per staff app, for example `https://<school host>/app/signed-in` (teacher)
   and `https://<school host>/driver/signed-in` (Munaxa Driver), list both in School's
   `IDENTITY_APP_REDIRECT_URI` (comma-separated) and set each app's
   `--dart-define=MUNAXA_SIGN_IN_RETURN` to its own.
2. Android App Links: publish `/.well-known/assetlinks.json` on the School host with
   `com.munaxa.teacher` and the SHA-256 fingerprint of the Play app signing key, and add an
   `android:autoVerify="true"` https intent filter for that host to the callback activity in
   `android/app/src/main/AndroidManifest.xml`.
3. iOS universal links: publish `/.well-known/apple-app-site-association` with
   `<TEAM ID>.com.munaxa.teacher`, and add the Associated Domains capability
   (`applinks:<school host>`) to the Runner target.

## Push notifications (later)

Firebase config files (`google-services.json`, `GoogleService-Info.plist`,
`firebase_options.dart`) stay out of git (see `.gitignore`); add them on the build machine when
push notifications are switched on.

# Munaxa Mobile (Flutter)

One Flutter codebase, three flavors (build entry points):

| Flavor | Entry point | Audience |
|--------|-------------|----------|
| Parent | `lib/main_parent.dart` | Parents |
| Student | `lib/main_student.dart` | Students |
| Teacher | `lib/main_teacher.dart` | Teachers |

## Stack
Flutter · Riverpod · GoRouter · Dio · Drift (offline) · Firebase (Auth/FCM) · Sentry · intl (AR/EN, RTL/LTR).

## Run

```bash
flutter pub get
flutter run --flavor parent  -t lib/main_parent.dart --dart-define=API_URL=http://localhost:4000/api/v1
flutter run --flavor student -t lib/main_student.dart
flutter run --flavor teacher -t lib/main_teacher.dart
```

## Test & analyze

```bash
flutter analyze
flutter test
```

## Notes
- Platform folders (`android/`, `ios/`) are in the repository with one flavor per app. Store
  builds need the owner's signing keys: see [RELEASE.md](RELEASE.md).
- The Teacher app reads only `/api/v1/teacher/*` (and the teacher's own notifications): timetable,
  my classes with attendance, homework and grades, and class messages. The server limits every
  call to the classes the teacher teaches.
- Offline-first attendance (write-ahead queue + background sync) is implemented in **Phase 7**.
- Firebase config files and `firebase_options.dart` are gitignored (secrets via env / CI).

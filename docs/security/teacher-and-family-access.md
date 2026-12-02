# Teacher, parent and student access on shared endpoints

The API serves school staff, teachers, parents and students from the same endpoints. Tenant RLS
keeps every caller inside their school. On top of that, `TeacherScopeService`
(`apps/api/src/teacher-portal/scope`) limits what a restricted caller can reach inside the school.

## Who is restricted

| Caller | How it is recognised | Reach |
| --- | --- | --- |
| School-wide staff | holds `section:manage`, `timetable:manage` or `attendance:configure` (principal, vice principal, school admin) | the whole school |
| Teacher | a linked Teacher profile, or `homework:manage`, `grade:import` or `attendance:create` without a profile | the classes they teach |
| Parent | the Parent role (a linked Parent profile gives the children) | their linked children |
| Student | the Student role (a linked Student profile gives the record) | themselves |
| Other staff (secretary, counselor, nurse, finance...) | none of the above | the whole school, as their permissions allow |

A teacher's classes are their `TeacherSection` assignments plus the sections where they teach a
lesson in a PUBLISHED timetable whose semester has not ended. An unlinked teacher, parent or
student login reaches nothing rather than the whole school.

## What each endpoint enforces

- Attendance (marking, lists, summary, current class): classes the teacher teaches. Student
  history: teachers for their students, parents for their children, students for themselves.
- Homework: teachers create only in their classes and subjects; change or delete only homework they
  set. Parents and students read the homework of their own class.
- Grades: teachers write only in subjects they teach in that class, and read only those subjects.
  Parents and students see all subjects of their own record.
- Behavior notes: teachers record and read for their students, and delete only notes they recorded.
- Reports: attendance, academic and behavior reports cover only the caller's students (and only
  their subjects, for academic). The financial report is refused to restricted callers.
- Announcements: restricted callers see school-wide ones, those for their group (teachers,
  parents, students), class messages for their own (or their child's) class, and their own.
- Presence, transport, timeline and cards: limited to the caller's students. A presence or bus
  event created from a scanned card is accepted for any student (the card proves presence); a
  typed-in student must be one of the teacher's.
- Teacher attendance: a teacher records and sees only their own row.

## Homework hand-ins and the missing-homework message (2026-12-02)

- `GET/PUT /api/v1/teacher/homework/:id/hand-ins`: only a teacher of the homework's class and
  subject (any teacher of that subject, not only the one who set it). Others, including a teacher
  of the class who does not teach that subject, get 404; staff without a teacher profile and
  parents get 403.
- Every student in a save must be an active student in the homework's class right now (checked
  against the class list, not only the scope, so school-wide rights do not widen it; withdrawn or
  graduated students are refused).
- A student can be marked missing only from the due day onwards, in the school's own timezone.
- The first time a student is marked missing, the student's linked parent accounts get one
  `HomeworkMissing` notification (EN + AR) with the student's name, subject, homework title and
  due date. Only current guardians (parent record not removed) with an ACTIVE account are told.
  `parentNotifiedAt` is claimed with a conditional update before sending, so repeated or
  concurrent saves never message twice; the claim is kept even if delivery fails part-way. Only
  when the student has no parent account at all is the claim released, so a save after a parent
  is linked can try again. No teacher-typed note is sent.
- Accepted (review 2026-12-02 L-3): the homework title is teacher-written text in a HIGH push, and
  there is no per-teacher rate limit. This matches what class messages already allow a teacher.

## Absence alert to parents (2026-12-02)

- Sent from the existing marking endpoints (`POST /api/v1/attendance/students/bulk` and `/qr`),
  after the marks are saved. Who may mark is unchanged: a teacher marks only their own class and
  its students (M-8); school-wide staff any class.
- Only for a mark of today in the school's own timezone. Back-filled or corrected past days and
  future dates send nothing.
- One `StudentAbsent` notification (EN + AR) per student per school day, whatever the number of
  class periods marked absent. It carries the student's name and the date only, no marker-typed
  note. Only active students; only current guardians (parent record not removed) with an ACTIVE
  account.
- `StudentAttendance.parentNotifiedAt` is claimed under a per-student, per-day advisory lock
  before sending, so re-syncs, corrections and concurrent saves never message twice. The claim is
  kept even if delivery fails part-way; it is given back only when nobody was reached at all. When
  the student has no parent account nothing is claimed, so a later absent mark that day, after a
  parent is linked, can still tell them.
- Only a student whose class is the marked class is alerted, so a mark filed under another class
  (possible for school-wide staff) never messages that family.
- Accepted (review 2026-12-02 M-1): the alert goes out on the first absent mark, with no delay and
  no follow-up if the mark is corrected, the same as the missing-homework message.
- A delivery failure is logged and never fails the attendance save (the offline queue would
  otherwise replay marks that are already stored).

## Known limits (accepted, review 2026-11-29 L-3)

- Attendance accepts any lesson number for the teacher's class; it is not checked against the
  timetable, so a teacher can mark a lesson slot that another teacher teaches in their class.
- A class teacher (assignment without a subject) may grade any subject in that class, including
  over another teacher's grade for the same assessment. Each grade keeps who saved it
  (`gradedById`).
- `TeacherSection` assignments have no school year and never expire. Remove a teacher's class
  assignment when they stop teaching that class (timetable lessons stop counting on their own when
  the semester ends).

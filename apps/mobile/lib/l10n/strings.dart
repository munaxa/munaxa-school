import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../features/settings/locale_controller.dart';

/// Lightweight bilingual string catalog (en/ar), looked up by key. Mirrors the web app's
/// `@school/i18n` t() approach without Flutter codegen, so it is fully analyzable here and
/// switches live with [localeProvider]. Falls back to English, then the key itself.
class AppStrings {
  const AppStrings(this.lang);

  final String lang;

  String t(String key) {
    final entry = _catalog[key];
    if (entry == null) return key;
    return entry[lang] ?? entry['en'] ?? key;
  }
}

/// Active strings for the current locale. `final s = ref.watch(stringsProvider); s.t('auth.signIn')`.
final stringsProvider = Provider<AppStrings>((ref) {
  return AppStrings(ref.watch(localeProvider).languageCode);
});

const Map<String, Map<String, String>> _catalog = {
  // Common chrome
  'common.signOut': {'en': 'Sign out', 'ar': 'تسجيل الخروج'},
  'common.retry': {'en': 'Retry', 'ar': 'إعادة المحاولة'},
  'common.loadError': {'en': 'Could not load this content.', 'ar': 'تعذّر تحميل المحتوى.'},
  'common.english': {'en': 'English', 'ar': 'الإنجليزية'},
  'common.arabic': {'en': 'Arabic', 'ar': 'العربية'},
  'common.syncNow': {'en': 'Sync now', 'ar': 'مزامنة الآن'},

  // Auth — login
  'auth.brand': {'en': 'Munaxa', 'ar': 'Munaxa'},
  'auth.schoolOptional': {'en': 'School (optional)', 'ar': 'المدرسة (اختياري)'},
  'auth.identifier': {'en': 'Email or username', 'ar': 'البريد الإلكتروني أو اسم المستخدم'},
  'auth.password': {'en': 'Password', 'ar': 'كلمة المرور'},
  'auth.identifierRequired': {
    'en': 'Enter your email or username',
    'ar': 'أدخل بريدك الإلكتروني أو اسم المستخدم'
  },
  'auth.passwordRequired': {'en': 'Enter your password', 'ar': 'أدخل كلمة المرور'},
  'auth.signIn': {'en': 'Sign in', 'ar': 'تسجيل الدخول'},
  'auth.signingIn': {'en': 'Signing in…', 'ar': 'جارٍ تسجيل الدخول…'},
  'auth.signInWithMunaxa': {'en': 'Sign in with Munaxa', 'ar': 'تسجيل الدخول عبر Munaxa'},
  'auth.schoolCode': {'en': 'School code', 'ar': 'رمز المدرسة'},
  'auth.schoolCodeRequired': {'en': 'Enter your school code', 'ar': 'أدخل رمز مدرستك'},
  'auth.usePassword': {'en': 'Sign in with a password', 'ar': 'تسجيل الدخول بكلمة مرور'},
  'auth.munaxa.failed': {
    'en': 'Sign in with Munaxa did not finish. Try again.',
    'ar': 'لم يكتمل تسجيل الدخول عبر Munaxa. حاول مرة أخرى.'
  },
  'auth.munaxa.cancelled': {'en': 'Sign in was cancelled.', 'ar': 'أُلغي تسجيل الدخول.'},
  'auth.munaxa.unavailable': {
    'en': 'This school does not sign in with Munaxa yet.',
    'ar': 'هذه المدرسة لا تستخدم تسجيل الدخول عبر Munaxa بعد.'
  },
  'auth.munaxa.no-account': {
    'en': 'No account at this school uses that Munaxa sign-in. Ask your school administrator.',
    'ar': 'لا يوجد حساب في هذه المدرسة مرتبط بحساب Munaxa هذا. راجع مسؤول المدرسة.'
  },
  'auth.munaxa.blocked': {
    'en': 'This account cannot sign in right now. Ask your school administrator.',
    'ar': 'لا يمكن لهذا الحساب تسجيل الدخول حاليًا. راجع مسؤول المدرسة.'
  },
  'auth.munaxa.mfa-required': {
    'en': 'Two-step verification could not be completed. Sign in again with the code from your authenticator app, or ask your school administrator.',
    'ar': 'تعذّر إكمال التحقق بخطوتين. سجّل الدخول مجددًا بالرمز من تطبيق المصادقة، أو راجع مسؤول المدرسة.'
  },
  'auth.munaxa.unverified-email': {
    'en': 'Your Munaxa email address is not confirmed yet. Open the invitation email from Munaxa, or ask your school administrator to send it again.',
    'ar': 'لم يتم تأكيد بريدك الإلكتروني في Munaxa بعد. افتح رسالة الدعوة من Munaxa، أو اطلب من مسؤول المدرسة إرسالها مجددًا.'
  },
  'auth.signInFailed': {
    'en': 'Sign in failed. Check your credentials.',
    'ar': 'فشل تسجيل الدخول. تحقّق من بياناتك.'
  },

  // Auth — change password
  'auth.setNewPassword': {'en': 'Set a new password', 'ar': 'تعيين كلمة مرور جديدة'},
  'auth.chooseNewPassword': {'en': 'Choose a new password', 'ar': 'اختر كلمة مرور جديدة'},
  'auth.tempPasswordHint': {
    'en': 'Your account uses a temporary password. Set your own to continue.',
    'ar': 'يستخدم حسابك كلمة مرور مؤقتة. عيّن كلمتك للمتابعة.'
  },
  'auth.currentPassword': {
    'en': 'Current (temporary) password',
    'ar': 'كلمة المرور الحالية (المؤقتة)'
  },
  'auth.newPassword': {'en': 'New password', 'ar': 'كلمة المرور الجديدة'},
  'auth.currentPasswordRequired': {
    'en': 'Enter the current password',
    'ar': 'أدخل كلمة المرور الحالية'
  },
  'auth.passwordRule': {
    'en': 'At least 10 characters, with upper, lower and a digit',
    'ar': '10 أحرف على الأقل، مع حرف كبير وصغير ورقم'
  },
  'auth.savePassword': {'en': 'Save password', 'ar': 'حفظ كلمة المرور'},
  'auth.saving': {'en': 'Saving…', 'ar': 'جارٍ الحفظ…'},
  'auth.changePasswordFailed': {
    'en': 'Could not change the password. Check the current one and try again.',
    'ar': 'تعذّر تغيير كلمة المرور. تحقّق من الحالية وحاول مجددًا.'
  },

  // Parent tabs
  'parent.tab.home': {'en': 'Home', 'ar': 'الرئيسية'},
  'parent.tab.requests': {'en': 'Requests', 'ar': 'الطلبات'},
  'parent.tab.meetings': {'en': 'Meetings', 'ar': 'الاجتماعات'},
  'parent.tab.documents': {'en': 'Documents', 'ar': 'المستندات'},
  'parent.tab.grades': {'en': 'Grades', 'ar': 'الدرجات'},

  // Student tabs
  'student.tab.home': {'en': 'My day', 'ar': 'يومي'},
  'student.tab.timetable': {'en': 'Timetable', 'ar': 'الجدول'},
  'student.tab.homework': {'en': 'Homework', 'ar': 'الواجبات'},
  'student.tab.resources': {'en': 'Resources', 'ar': 'المصادر'},
  'student.tab.grades': {'en': 'Grades', 'ar': 'الدرجات'},

  // Grades view
  'grades.overall': {'en': 'Overall', 'ar': 'المعدل العام'},
  'grades.subjects': {'en': 'Subjects', 'ar': 'المواد'},
  'grades.empty': {'en': 'No grades recorded yet.', 'ar': 'لا توجد درجات مسجّلة بعد.'},
  'grades.assessments': {'en': 'assessments', 'ar': 'تقييم'},
  'grades.selectChild': {'en': 'Select a child to view grades.', 'ar': 'اختر طفلًا لعرض الدرجات.'},

  // Teacher tabs
  'teacher.tab.today': {'en': 'Timetable', 'ar': 'الجدول'},
  'teacher.tab.classes': {'en': 'My classes', 'ar': 'صفوفي'},
  'teacher.tab.messages': {'en': 'Messages', 'ar': 'الرسائل'},
  'teacher.tab.account': {'en': 'Account', 'ar': 'الحساب'},

  // Teacher app
  'teacher.hello': {'en': 'Hello,', 'ar': 'مرحبًا،'},
  'teacher.today': {'en': 'Today', 'ar': 'اليوم'},
  'teacher.prevDay': {'en': 'Previous day', 'ar': 'اليوم السابق'},
  'teacher.nextDay': {'en': 'Next day', 'ar': 'اليوم التالي'},
  'teacher.noLessons': {'en': 'No lessons on this day.', 'ar': 'لا توجد حصص في هذا اليوم.'},
  'teacher.cancelled': {'en': 'Cancelled', 'ar': 'ملغاة'},
  'teacher.now': {'en': 'Now', 'ar': 'الآن'},
  'teacher.noClasses': {
    'en': 'No classes are assigned to you yet. Ask your school administrator.',
    'ar': 'لم تُسند إليك صفوف بعد. تواصل مع إدارة المدرسة.'
  },
  'teacher.students': {'en': 'students', 'ar': 'طالب'},
  'teacher.classTeacher': {'en': 'Class teacher', 'ar': 'مربّي الصف'},
  'teacher.attendance': {'en': 'Attendance', 'ar': 'الحضور'},
  'teacher.homework': {'en': 'Homework', 'ar': 'الواجبات'},
  'teacher.grades': {'en': 'Grades', 'ar': 'الدرجات'},
  'teacher.setHomework': {'en': 'Set homework', 'ar': 'إضافة واجب'},
  'teacher.noHomework': {'en': 'No homework for this class yet.', 'ar': 'لا توجد واجبات لهذا الصف بعد.'},
  'teacher.due': {'en': 'Due', 'ar': 'الموعد'},
  'teacher.remove': {'en': 'Remove', 'ar': 'حذف'},
  'teacher.subject': {'en': 'Subject', 'ar': 'المادة'},
  'teacher.homeworkTitle': {'en': 'Title', 'ar': 'العنوان'},
  'teacher.details': {'en': 'Details (optional)', 'ar': 'التفاصيل (اختياري)'},
  'teacher.save': {'en': 'Save', 'ar': 'حفظ'},
  'teacher.saveFailed': {'en': 'Could not save. Try again.', 'ar': 'تعذّر الحفظ. حاول مجددًا.'},
  'teacher.fillTitleSubject': {'en': 'Add a subject and a title.', 'ar': 'أضف المادة والعنوان.'},
  'teacher.newAssessment': {'en': 'New assessment', 'ar': 'تقييم جديد'},
  'teacher.assessment': {'en': 'Assessment', 'ar': 'التقييم'},
  'teacher.assessmentHint': {'en': 'e.g. Quiz 1', 'ar': 'مثال: اختبار قصير 1'},
  'teacher.maxScore': {'en': 'Out of', 'ar': 'من'},
  'teacher.saveGrades': {'en': 'Save grades', 'ar': 'حفظ الدرجات'},
  'teacher.gradesSaved': {'en': 'Grades saved', 'ar': 'تم حفظ الدرجات'},
  'teacher.fillAssessment': {
    'en': 'Add the subject, the assessment name and the maximum score.',
    'ar': 'أضف المادة واسم التقييم والعلامة القصوى.'
  },
  'teacher.scoreRange': {
    'en': 'Each score must be between 0 and the maximum.',
    'ar': 'يجب أن تكون كل علامة بين 0 والعلامة القصوى.'
  },
  'teacher.enterAScore': {'en': 'Enter at least one score.', 'ar': 'أدخل علامة واحدة على الأقل.'},
  'teacher.messageClass': {'en': 'Message the class', 'ar': 'مراسلة الصف'},
  'teacher.newMessage': {'en': 'New message', 'ar': 'رسالة جديدة'},
  'teacher.inbox': {'en': 'Inbox', 'ar': 'الوارد'},
  'teacher.sent': {'en': 'Sent', 'ar': 'المرسلة'},
  'teacher.noSent': {'en': 'You have not sent any messages yet.', 'ar': 'لم ترسل أي رسائل بعد.'},
  'teacher.toClass': {'en': 'To class', 'ar': 'إلى الصف'},
  'teacher.messageAudience': {
    'en': 'Students in this class and their parents will get this message.',
    'ar': 'سيصل هذا الإشعار إلى طلاب الصف وأولياء أمورهم.'
  },
  'teacher.messageTitle': {'en': 'Subject line', 'ar': 'العنوان'},
  'teacher.messageBody': {'en': 'Message', 'ar': 'الرسالة'},
  'teacher.send': {'en': 'Send', 'ar': 'إرسال'},
  'teacher.sending': {'en': 'Sending…', 'ar': 'جارٍ الإرسال…'},
  'teacher.messageSent': {'en': 'Message sent', 'ar': 'تم إرسال الرسالة'},
  'teacher.sendFailed': {'en': 'Could not send. Try again.', 'ar': 'تعذّر الإرسال. حاول مجددًا.'},
  'teacher.fillMessage': {
    'en': 'Choose a class and write a subject line and a message.',
    'ar': 'اختر الصف واكتب العنوان والرسالة.'
  },
  'account.name': {'en': 'Name', 'ar': 'الاسم'},

  // Dashboard metric labels (shared parent/student)
  'metric.attendance30': {'en': 'Attendance (30d)', 'ar': 'الحضور (30 يومًا)'},
  'metric.upcomingHomework': {'en': 'Upcoming homework', 'ar': 'الواجبات القادمة'},
  'metric.homeworkDue': {'en': 'Homework due', 'ar': 'واجبات مستحقة'},
  'metric.outstanding': {'en': 'Outstanding', 'ar': 'المبلغ المستحق'},
  'metric.unread': {'en': 'Unread', 'ar': 'غير مقروء'},
  'metric.pendingLeave': {'en': 'Pending leave', 'ar': 'إجازات معلّقة'},
  'metric.ptmBookings': {'en': 'PTM bookings', 'ar': 'حجوزات اللقاءات'},
  'metric.points': {'en': 'Points', 'ar': 'النقاط'},
  'metric.level': {'en': 'Level', 'ar': 'المستوى'},
  'metric.streak': {'en': 'Streak', 'ar': 'التتابع'},
  'metric.achievements': {'en': 'Achievements', 'ar': 'الإنجازات'},
  'metric.unreadNotifications': {'en': 'Unread notifications', 'ar': 'إشعارات غير مقروءة'},

  // Empty states
  'empty.noChildren': {
    'en': 'No children are linked to your account yet.',
    'ar': 'لا يوجد أبناء مرتبطون بحسابك بعد.'
  },
  'empty.noTimetable': {'en': 'No timetable yet.', 'ar': 'لا يوجد جدول بعد.'},
  'empty.noHomework': {'en': 'No homework. Enjoy! 🎉', 'ar': 'لا توجد واجبات. استمتع! 🎉'},
  'empty.noResources': {'en': 'No resources yet.', 'ar': 'لا توجد مصادر بعد.'},
  'empty.noNotifications': {'en': 'No notifications.', 'ar': 'لا توجد إشعارات.'},
  'empty.noRequests': {
    'en': 'No leave or absence requests yet.',
    'ar': 'لا توجد طلبات إجازة أو غياب بعد.'
  },
  'empty.noBookings': {'en': 'No bookings yet.', 'ar': 'لا توجد حجوزات بعد.'},
  'empty.noOpenSlots': {'en': 'No open slots right now.', 'ar': 'لا توجد مواعيد متاحة حاليًا.'},
  'empty.noDocuments': {
    'en': 'No documents for this child yet.',
    'ar': 'لا توجد مستندات لهذا الطفل بعد.'
  },
  'empty.noSections': {'en': 'No classrooms found for this school.', 'ar': 'لا توجد شُعب لهذه المدرسة.'},
  'empty.noStudents': {'en': 'No students in this section.', 'ar': 'لا يوجد طلاب في هذه الشعبة.'},

  // Requests
  'requests.new': {'en': 'New request', 'ar': 'طلب جديد'},
  'requests.leave': {'en': 'Leave', 'ar': 'إجازة'},
  'requests.absence': {'en': 'Absence', 'ar': 'غياب'},
  'requests.startDate': {'en': 'Start date', 'ar': 'تاريخ البدء'},
  'requests.endDate': {'en': 'End date', 'ar': 'تاريخ الانتهاء'},
  'requests.reason': {'en': 'Reason', 'ar': 'السبب'},
  'requests.submit': {'en': 'Submit request', 'ar': 'إرسال الطلب'},
  'requests.submitting': {'en': 'Submitting…', 'ar': 'جارٍ الإرسال…'},
  'requests.selectChildFirst': {'en': 'Select a child first.', 'ar': 'اختر طفلًا أولًا.'},
  'requests.pickDatesReason': {
    'en': 'Pick dates and add a reason.',
    'ar': 'اختر التواريخ وأضف سببًا.'
  },
  'requests.submitFailed': {
    'en': 'Could not submit the request. Try again.',
    'ar': 'تعذّر إرسال الطلب. حاول مجددًا.'
  },
  'common.cancel': {'en': 'Cancel', 'ar': 'إلغاء'},

  // Meetings (PTM)
  'meetings.yourBookings': {'en': 'Your bookings', 'ar': 'حجوزاتك'},
  'meetings.openSlots': {'en': 'Open slots', 'ar': 'المواعيد المتاحة'},
  'meetings.book': {'en': 'Book', 'ar': 'حجز'},
  'meetings.booking': {'en': 'Booking', 'ar': 'حجز'},
  'meetings.locationTbd': {'en': 'Location TBD', 'ar': 'الموقع لاحقًا'},
  'meetings.bookFailed': {'en': 'Could not book this slot.', 'ar': 'تعذّر حجز هذا الموعد.'},

  // Documents
  'documents.upload': {'en': 'Upload', 'ar': 'رفع'},
  'documents.uploading': {'en': 'Uploading…', 'ar': 'جارٍ الرفع…'},
  'documents.uploadTitle': {'en': 'Upload document', 'ar': 'رفع مستند'},
  'documents.title': {'en': 'Title', 'ar': 'العنوان'},
  'documents.category': {'en': 'Category', 'ar': 'الفئة'},
  'documents.addTitle': {'en': 'Add a title.', 'ar': 'أضف عنوانًا.'},
  'documents.uploadFailed': {'en': 'Upload failed. Try again.', 'ar': 'فشل الرفع. حاول مجددًا.'},
  'documents.openFailed': {'en': 'Could not open this document.', 'ar': 'تعذّر فتح هذا المستند.'},
  'resources.openFailed': {'en': 'Could not open this resource.', 'ar': 'تعذّر فتح هذا المصدر.'},

  // Teacher class (attendance)
  'class.period': {'en': 'Period', 'ar': 'الحصة'},
  'class.markAllPresent': {'en': 'Mark all present', 'ar': 'تعليم الجميع حاضرين'},
  'class.marked': {'en': 'marked', 'ar': 'تم تعليمهم'},
  'class.save': {'en': 'Save attendance', 'ar': 'حفظ الحضور'},
  'class.saved': {'en': 'Attendance saved', 'ar': 'تم حفظ الحضور'},
  'class.queued': {
    'en': 'Saved locally — will sync when online.',
    'ar': 'تم الحفظ محليًا — ستتم المزامنة عند الاتصال.'
  },
  'class.pendingSync': {'en': 'mark(s) waiting to sync', 'ar': 'علامة بانتظار المزامنة'},

  // Account
  'account.roles': {'en': 'Roles', 'ar': 'الأدوار'},
  'account.school': {'en': 'School', 'ar': 'المدرسة'},
};

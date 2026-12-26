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

  /// [t] with `{name}` placeholders filled in, e.g. `s.f('bus.km', {'n': '2.3'})`.
  String f(String key, Map<String, String> values) {
    var text = t(key);
    values.forEach((name, value) => text = text.replaceAll('{$name}', value));
    return text;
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
  'account.menu': {'en': 'Account', 'ar': 'الحساب'},

  // Fingerprint or face lock (same words as the Munaxa Work app)
  'lock.setting': {
    'en': 'Sign in with my fingerprint or face',
    'ar': 'تسجيل الدخول ببصمتي أو وجهي',
  },
  'lock.settingHelp': {
    'en': 'Open the app with your fingerprint or face instead of signing in each time.',
    'ar': 'افتح التطبيق ببصمتك أو وجهك بدل تسجيل الدخول في كل مرة.',
  },
  'lock.enableReason': {
    'en': 'Confirm it is you to turn this on',
    'ar': 'أكّد هويتك لتفعيل هذه الميزة',
  },
  'lock.reason': {'en': 'Open Munaxa', 'ar': 'افتح Munaxa'},
  'lock.title': {'en': 'Welcome back', 'ar': 'أهلًا بعودتك'},
  'lock.body': {
    'en': 'Use your fingerprint or face to open the app.',
    'ar': 'استخدم بصمتك أو وجهك لفتح التطبيق.',
  },
  'lock.use': {'en': 'Use fingerprint or face', 'ar': 'استخدم البصمة أو الوجه'},
  'lock.failed': {
    'en': 'That did not work. Try again, or sign in with your password.',
    'ar': 'لم ينجح ذلك. حاول مجددًا، أو سجّل الدخول بكلمة المرور.',
  },
  'lock.signInInstead': {
    'en': 'Sign in with my password instead',
    'ar': 'تسجيل الدخول بكلمة المرور بدلًا من ذلك',
  },
  'lock.turnedOn': {
    'en': 'Fingerprint or face sign-in is on.',
    'ar': 'تم تفعيل تسجيل الدخول بالبصمة أو الوجه.',
  },
  'lock.turnedOff': {
    'en': 'Fingerprint or face sign-in is off.',
    'ar': 'تم إيقاف تسجيل الدخول بالبصمة أو الوجه.',
  },
  'lock.notTurnedOn': {
    'en': 'Not turned on. Set up a fingerprint or face in your phone settings, then try again.',
    'ar': 'لم يتم التفعيل. أضف بصمة أو وجهًا من إعدادات هاتفك ثم حاول مجددًا.',
  },

  // Auth — login
  'auth.brand': {'en': 'Munaxa', 'ar': 'Munaxa'},
  'auth.schoolOptional': {'en': 'School (optional)', 'ar': 'المدرسة (اختياري)'},
  'auth.identifier': {'en': 'Email or username', 'ar': 'البريد الإلكتروني أو اسم المستخدم'},
  'auth.password': {'en': 'Password', 'ar': 'كلمة المرور'},
  'auth.identifierRequired': {
    'en': 'Enter your email or username',
    'ar': 'أدخل بريدك الإلكتروني أو اسم المستخدم',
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
    'ar': 'لم يكتمل تسجيل الدخول عبر Munaxa. حاول مرة أخرى.',
  },
  'auth.munaxa.cancelled': {'en': 'Sign in was cancelled.', 'ar': 'أُلغي تسجيل الدخول.'},
  'auth.munaxa.unavailable': {
    'en': 'This school does not sign in with Munaxa yet.',
    'ar': 'هذه المدرسة لا تستخدم تسجيل الدخول عبر Munaxa بعد.',
  },
  'auth.munaxa.no-account': {
    'en': 'No account at this school uses that Munaxa sign-in. Ask your school administrator.',
    'ar': 'لا يوجد حساب في هذه المدرسة مرتبط بحساب Munaxa هذا. راجع مسؤول المدرسة.',
  },
  'auth.munaxa.blocked': {
    'en': 'This account cannot sign in right now. Ask your school administrator.',
    'ar': 'لا يمكن لهذا الحساب تسجيل الدخول حاليًا. راجع مسؤول المدرسة.',
  },
  'auth.munaxa.mfa-required': {
    'en':
        'Two-step verification could not be completed. Sign in again with the code from your authenticator app, or ask your school administrator.',
    'ar':
        'تعذّر إكمال التحقق بخطوتين. سجّل الدخول مجددًا بالرمز من تطبيق المصادقة، أو راجع مسؤول المدرسة.',
  },
  'auth.munaxa.unverified-email': {
    'en':
        'Your Munaxa email address is not confirmed yet. Open the invitation email from Munaxa, or ask your school administrator to send it again.',
    'ar':
        'لم يتم تأكيد بريدك الإلكتروني في Munaxa بعد. افتح رسالة الدعوة من Munaxa، أو اطلب من مسؤول المدرسة إرسالها مجددًا.',
  },
  'auth.signInFailed': {
    'en': 'Sign in failed. Check your credentials.',
    'ar': 'فشل تسجيل الدخول. تحقّق من بياناتك.',
  },

  // Auth — the app's own sign-in screen (staff apps sign in with Munaxa Identity)
  'auth.welcome': {'en': 'Welcome back', 'ar': 'أهلًا بعودتك'},
  'auth.tagline.teacher': {
    'en': 'Your classes, attendance and messages.',
    'ar': 'صفوفك والحضور والرسائل.',
  },
  'auth.tagline.driver': {
    'en': 'Share your bus with families on the way.',
    'ar': 'شارك موقع حافلتك مع الأهالي أثناء الرحلة.',
  },
  'auth.tagline.parent': {
    'en': 'Your children’s school, in your pocket.',
    'ar': 'مدرسة أبنائك في جيبك.',
  },
  'auth.tagline.student': {
    'en': 'Your timetable, homework and grades.',
    'ar': 'جدولك وواجباتك ودرجاتك.',
  },
  'auth.form.title': {'en': 'Sign in', 'ar': 'تسجيل الدخول'},
  'auth.form.staffBody': {'en': 'Use your Munaxa account.', 'ar': 'استخدم حسابك في Munaxa.'},
  'auth.form.email': {'en': 'Email', 'ar': 'البريد الإلكتروني'},
  'auth.form.showPassword': {'en': 'Show password', 'ar': 'إظهار كلمة المرور'},
  'auth.form.hidePassword': {'en': 'Hide password', 'ar': 'إخفاء كلمة المرور'},
  'auth.form.fillBoth': {
    'en': 'Enter your email and password.',
    'ar': 'أدخل بريدك الإلكتروني وكلمة المرور.',
  },
  'auth.form.forgot': {'en': 'Forgot your password?', 'ar': 'نسيت كلمة المرور؟'},
  // Staff with no email (owner request, 2 Dec 2026; Identity ADR-0015).
  'auth.form.withNumber': {
    'en': 'Sign in with your employee number',
    'ar': 'تسجيل الدخول بالرقم الوظيفي',
  },
  'auth.form.withEmail': {'en': 'Sign in with your email', 'ar': 'تسجيل الدخول بالبريد الإلكتروني'},
  'auth.form.numberBody': {
    'en': 'Your school, your employee number and your password.',
    'ar': 'مدرستك ورقمك الوظيفي وكلمة المرور.',
  },
  'auth.form.organization': {'en': 'Organisation', 'ar': 'المؤسسة'},
  'auth.form.organizationHint': {
    'en': 'As your administrator gave it to you, e.g. al-noor',
    'ar': 'كما أعطاك إياه المسؤول، مثل al-noor',
  },
  'auth.form.change': {'en': 'Change', 'ar': 'تغيير'},
  'auth.form.employeeNumber': {'en': 'Employee number', 'ar': 'الرقم الوظيفي'},
  'auth.form.fillNumber': {
    'en': 'Type the organisation, your employee number and your password.',
    'ar': 'اكتب المؤسسة ورقمك الوظيفي وكلمة المرور.',
  },
  'auth.form.numberNotMatching': {
    'en': 'That organisation, employee number and password do not match.',
    'ar': 'المؤسسة والرقم الوظيفي وكلمة المرور غير متطابقة.',
  },
  'auth.form.haveSetupCode': {
    'en': 'First time, or have a setup code from your administrator?',
    'ar': 'أول مرة، أو لديك رمز إعداد من المسؤول؟',
  },
  'reset.setupTitle': {'en': 'Set up your password', 'ar': 'إعداد كلمة المرور'},
  'reset.setupBody': {
    'en':
        'Type the organisation, your employee number and the 8-digit setup code your administrator gave you.',
    'ar': 'اكتب المؤسسة ورقمك الوظيفي ورمز الإعداد المكوّن من 8 أرقام الذي أعطاك إياه المسؤول.',
  },
  'reset.setupCode': {'en': 'Setup code', 'ar': 'رمز الإعداد'},
  'auth.form.or': {'en': 'or', 'ar': 'أو'},
  'auth.form.company': {
    'en': 'Sign in with Microsoft or Google',
    'ar': 'تسجيل الدخول عبر Microsoft أو Google',
  },
  'auth.form.waitingForBrowser': {
    'en': 'Finish signing in in the browser…',
    'ar': 'أكمل تسجيل الدخول في المتصفح…',
  },
  'auth.form.continueInBrowser': {'en': 'Continue in the browser', 'ar': 'المتابعة في المتصفح'},
  'auth.form.haveSchoolCode': {'en': 'I have a school code', 'ar': 'لدي رمز مدرسة'},
  'auth.form.twoStepTitle': {'en': 'Two-step verification', 'ar': 'التحقق بخطوتين'},
  'auth.form.twoStepBody': {
    'en': 'Enter the 6-digit code from your authenticator app.',
    'ar': 'أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة.',
  },
  'auth.form.recoveryBody': {
    'en': 'Enter one of the recovery codes you saved when you set up two-step verification.',
    'ar': 'أدخل أحد رموز الاسترداد التي حفظتها عند إعداد التحقق بخطوتين.',
  },
  'auth.form.code': {'en': '6-digit code', 'ar': 'الرمز من 6 أرقام'},
  'auth.form.recoveryCode': {'en': 'Recovery code', 'ar': 'رمز الاسترداد'},
  'auth.form.useRecovery': {
    'en': 'Use a recovery code instead',
    'ar': 'استخدم رمز استرداد بدلًا من ذلك',
  },
  'auth.form.useAuthenticator': {
    'en': 'Use the authenticator app instead',
    'ar': 'استخدم تطبيق المصادقة بدلًا من ذلك',
  },
  'auth.form.verify': {'en': 'Verify', 'ar': 'تحقّق'},
  'auth.form.back': {'en': 'Back', 'ar': 'رجوع'},
  'auth.form.chooseTitle': {'en': 'Choose where to sign in', 'ar': 'اختر جهة تسجيل الدخول'},
  'auth.form.chooseBody': {
    'en': 'Your account belongs to more than one organisation. Choose your school’s.',
    'ar': 'حسابك تابع لأكثر من جهة. اختر جهة مدرستك.',
  },
  // Why a step did not move on (Identity's and School's codes).
  'auth.form.error.invalid_credentials': {
    'en': 'That email and password don’t match. Check them and try again.',
    'ar': 'البريد الإلكتروني وكلمة المرور غير متطابقين. تحقّق منهما وحاول مجددًا.',
  },
  'auth.form.error.passkey_required': {
    'en':
        'Your school signs you in with a passkey, not a password. Continue in the browser to use it.',
    'ar': 'تسجّلك مدرستك بمفتاح مرور وليس بكلمة مرور. تابع في المتصفح لاستخدامه.',
  },
  'auth.form.error.invalid_code': {
    'en': 'That code isn’t right. Try the newest code in the app.',
    'ar': 'الرمز غير صحيح. جرّب أحدث رمز في التطبيق.',
  },
  'auth.form.error.expired': {
    'en': 'That took too long. Sign in again.',
    'ar': 'استغرق ذلك وقتًا طويلًا. سجّل الدخول مجددًا.',
  },
  'auth.form.error.locked': {
    'en': 'Too many wrong codes. Wait a few minutes, then sign in again.',
    'ar': 'رموز خاطئة كثيرة. انتظر بضع دقائق ثم سجّل الدخول مجددًا.',
  },
  'auth.form.error.slow_down': {
    'en': 'Too many tries. Wait a moment, then try again.',
    'ar': 'محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.',
  },
  'auth.form.error.slow_down_seconds': {
    'en': 'Too many tries. Try again in {n} seconds.',
    'ar': 'محاولات كثيرة. حاول مجددًا بعد {n} ثانية.',
  },
  'auth.form.error.offline': {
    'en': 'Can’t reach Munaxa. Check your connection and try again.',
    'ar': 'تعذّر الوصول إلى Munaxa. تحقّق من اتصالك وحاول مجددًا.',
  },
  'auth.form.error.two_step_setup_required': {
    'en': 'Your account needs two-step verification first. Set it up in the browser, once.',
    'ar': 'يحتاج حسابك إلى التحقق بخطوتين أولًا. أعدّه في المتصفح مرة واحدة.',
  },
  'auth.form.error.password_change_required': {
    'en': 'You need to choose a new password first. Do it in the browser, once.',
    'ar': 'عليك اختيار كلمة مرور جديدة أولًا. قم بذلك في المتصفح مرة واحدة.',
  },
  'auth.form.error.mfa-required': {
    'en': 'Munaxa staff sign in with two-step verification. Set it up in the browser, once.',
    'ar': 'يسجّل فريق Munaxa الدخول بالتحقق بخطوتين. أعدّه في المتصفح مرة واحدة.',
  },
  'auth.form.error.company-not-offered': {
    'en':
        'Your organisation does not use Microsoft or Google sign-in with Munaxa. Sign in with your password.',
    'ar':
        'لا تستخدم مؤسستك تسجيل الدخول عبر Microsoft أو Google مع Munaxa. سجّل الدخول بكلمة المرور.',
  },
  'auth.form.error.company-failed': {
    'en': 'Microsoft or Google sign-in did not finish. Try again.',
    'ar': 'لم يكتمل تسجيل الدخول عبر Microsoft أو Google. حاول مجددًا.',
  },
  'auth.form.emailFirst': {
    'en': 'Type your email first, then choose Microsoft or Google.',
    'ar': 'اكتب بريدك الإلكتروني أولًا، ثم اختر Microsoft أو Google.',
  },
  'auth.form.error.password_rejected': {
    'en':
        'That password is not allowed. Choose a longer one that is not common and not one you used before.',
    'ar': 'كلمة المرور هذه غير مسموحة. اختر كلمة أطول، غير شائعة ولم تستخدمها من قبل.',
  },
  'auth.form.error.reset_not_offered': {
    'en': 'Your organisation resets passwords for you. Ask your administrator.',
    'ar': 'تتولى مؤسستك إعادة تعيين كلمات المرور. اسأل المسؤول.',
  },
  'auth.form.error.confirm_required': {
    'en': 'Please sign in again to change this.',
    'ar': 'يرجى تسجيل الدخول مجددًا لتغيير هذا.',
  },
  'auth.form.error.required_by_organization': {
    'en': 'Your organisation requires two-step verification, so it cannot be turned off.',
    'ar': 'تشترط مؤسستك التحقق بخطوتين، لذا لا يمكن إيقافه.',
  },
  'auth.form.error.temporarily_unavailable': {
    'en': 'This is temporarily unavailable. Try again later.',
    'ar': 'هذا غير متاح مؤقتًا. حاول لاحقًا.',
  },

  // Forgotten password, on the app's own screens (Identity ADR-0014)
  'reset.title': {'en': 'Reset your password', 'ar': 'إعادة تعيين كلمة المرور'},
  'reset.emailBody': {
    'en': 'Type your email. We will email you an 8-digit code.',
    'ar': 'اكتب بريدك الإلكتروني. سنرسل إليك رمزًا من 8 أرقام.',
  },
  'reset.sendCode': {'en': 'Email me a code', 'ar': 'أرسل لي رمزًا'},
  'reset.codeBody': {
    'en': 'If {email} has a Munaxa account, a code is on its way. Type it here.',
    'ar': 'إذا كان للعنوان {email} حساب في Munaxa فالرمز في طريقه إليك. اكتبه هنا.',
  },
  'reset.code': {'en': '8-digit code', 'ar': 'رمز من 8 أرقام'},
  'reset.sendAnother': {'en': 'Send a new code', 'ar': 'إرسال رمز جديد'},
  'reset.newBody': {'en': 'Choose a new password.', 'ar': 'اختر كلمة مرور جديدة.'},
  'reset.repeat': {'en': 'New password again', 'ar': 'كلمة المرور الجديدة مرة أخرى'},
  'reset.differ': {
    'en': 'The two passwords are not the same.',
    'ar': 'كلمتا المرور غير متطابقتين.',
  },
  'reset.save': {'en': 'Save password', 'ar': 'حفظ كلمة المرور'},
  'reset.done': {
    'en': 'Your password is changed. Sign in with it now.',
    'ar': 'تم تغيير كلمة المرور. سجّل الدخول بها الآن.',
  },
  'reset.backToSignIn': {'en': 'Back to sign in', 'ar': 'العودة إلى تسجيل الدخول'},

  // Two-step settings, on the app's own screen (Identity ADR-0014)
  'twoStep.title': {'en': 'Two-step verification', 'ar': 'التحقق بخطوتين'},
  'twoStep.signInBody': {
    'en': 'Type your Munaxa password to see or change two-step verification.',
    'ar': 'اكتب كلمة مرور Munaxa لعرض التحقق بخطوتين أو تغييره.',
  },
  'twoStep.on': {'en': 'On', 'ar': 'مفعّل'},
  'twoStep.off': {'en': 'Off', 'ar': 'غير مفعّل'},
  'twoStep.intro': {
    'en':
        'Two-step verification asks for a code from an authenticator app after your password. It is your choice, and it keeps your account safe even if someone learns your password.',
    'ar':
        'يطلب التحقق بخطوتين رمزًا من تطبيق المصادقة بعد كلمة المرور. القرار لك، وهو يحمي حسابك حتى لو عرف أحد كلمة مرورك.',
  },
  'twoStep.codesLeft': {
    'en': 'You have {n} of 10 recovery codes left.',
    'ar': 'بقي لديك {n} من 10 رموز استرداد.',
  },
  'twoStep.turnOn': {'en': 'Turn on two-step verification', 'ar': 'تفعيل التحقق بخطوتين'},
  'twoStep.turnOff': {'en': 'Turn off two-step verification', 'ar': 'إيقاف التحقق بخطوتين'},
  'twoStep.turnOffQuestion': {
    'en': 'Turn off two-step verification? Your password alone will open your account.',
    'ar': 'هل تريد إيقاف التحقق بخطوتين؟ ستكفي كلمة المرور وحدها لفتح حسابك.',
  },
  'twoStep.turnOffConfirm': {'en': 'Turn off', 'ar': 'إيقاف'},
  'twoStep.newCodes': {'en': 'Get new recovery codes', 'ar': 'الحصول على رموز استرداد جديدة'},
  'twoStep.setupBody': {
    'en':
        'Add Munaxa to your authenticator app (Microsoft Authenticator, Google Authenticator or similar): open it there, or type this key. Then type the 6-digit code it shows.',
    'ar':
        'أضف Munaxa إلى تطبيق المصادقة (Microsoft Authenticator أو Google Authenticator أو غيرهما): افتحه هناك، أو اكتب هذا المفتاح. ثم اكتب الرمز المكوّن من 6 أرقام الذي يظهره.',
  },
  'twoStep.openApp': {'en': 'Open in my authenticator app', 'ar': 'فتح في تطبيق المصادقة'},
  'twoStep.copyKey': {'en': 'Copy key', 'ar': 'نسخ المفتاح'},
  'twoStep.codesTitle': {'en': 'Your recovery codes', 'ar': 'رموز الاسترداد'},
  'twoStep.codesBody': {
    'en':
        'Keep these somewhere safe. Each one works once, if you lose your phone. They are shown only now.',
    'ar': 'احفظها في مكان آمن. يعمل كل رمز مرة واحدة إذا فقدت هاتفك. لن تظهر إلا الآن.',
  },
  'twoStep.copyCodes': {'en': 'Copy codes', 'ar': 'نسخ الرموز'},
  'twoStep.copied': {'en': 'Copied.', 'ar': 'تم النسخ.'},
  'twoStep.done': {'en': 'Done', 'ar': 'تم'},
  'twoStep.nowOn': {'en': 'Two-step verification is on.', 'ar': 'تم تفعيل التحقق بخطوتين.'},
  'twoStep.nowOff': {'en': 'Two-step verification is off.', 'ar': 'تم إيقاف التحقق بخطوتين.'},
  'twoStep.required': {
    'en': 'Your organisation requires two-step verification, so it cannot be turned off.',
    'ar': 'تشترط مؤسستك التحقق بخطوتين، لذا لا يمكن إيقافه.',
  },
  'twoStep.companyAccount': {
    'en':
        'You sign in with Microsoft or Google, so two-step verification is set by your organisation there.',
    'ar': 'أنت تسجّل الدخول عبر Microsoft أو Google، لذا تضبط مؤسستك التحقق بخطوتين هناك.',
  },
  'common.continue': {'en': 'Continue', 'ar': 'متابعة'},
  'auth.form.error.unavailable': {
    'en': 'Signing in here is not available right now. Try again later.',
    'ar': 'تسجيل الدخول هنا غير متاح حاليًا. حاول لاحقًا.',
  },
  'auth.form.error.no-school': {
    'en': 'Your Munaxa account is not part of a school here. Ask your school administrator.',
    'ar': 'حسابك في Munaxa غير تابع لمدرسة هنا. راجع مسؤول المدرسة.',
  },
  'auth.form.error.failed': {
    'en': 'Signing in didn’t work. Try again.',
    'ar': 'لم ينجح تسجيل الدخول. حاول مجددًا.',
  },

  // Auth — change password
  'auth.setNewPassword': {'en': 'Set a new password', 'ar': 'تعيين كلمة مرور جديدة'},
  'auth.chooseNewPassword': {'en': 'Choose a new password', 'ar': 'اختر كلمة مرور جديدة'},
  'auth.tempPasswordHint': {
    'en': 'Your account uses a temporary password. Set your own to continue.',
    'ar': 'يستخدم حسابك كلمة مرور مؤقتة. عيّن كلمتك للمتابعة.',
  },
  'auth.currentPassword': {
    'en': 'Current (temporary) password',
    'ar': 'كلمة المرور الحالية (المؤقتة)',
  },
  'auth.newPassword': {'en': 'New password', 'ar': 'كلمة المرور الجديدة'},
  'auth.currentPasswordRequired': {
    'en': 'Enter the current password',
    'ar': 'أدخل كلمة المرور الحالية',
  },
  'auth.passwordRule': {
    'en': 'At least 10 characters, with upper, lower and a digit',
    'ar': '10 أحرف على الأقل، مع حرف كبير وصغير ورقم',
  },
  'auth.savePassword': {'en': 'Save password', 'ar': 'حفظ كلمة المرور'},
  'auth.saving': {'en': 'Saving…', 'ar': 'جارٍ الحفظ…'},
  'auth.changePasswordFailed': {
    'en': 'Could not change the password. Check the current one and try again.',
    'ar': 'تعذّر تغيير كلمة المرور. تحقّق من الحالية وحاول مجددًا.',
  },

  // Parent tabs
  'parent.tab.home': {'en': 'Home', 'ar': 'الرئيسية'},
  'parent.tab.requests': {'en': 'Requests', 'ar': 'الطلبات'},
  'parent.tab.meetings': {'en': 'Meetings', 'ar': 'الاجتماعات'},
  'parent.tab.documents': {'en': 'Documents', 'ar': 'المستندات'},
  'parent.tab.grades': {'en': 'Grades', 'ar': 'الدرجات'},
  // Parent app redesign (owner, 26 Dec 2026)
  'parent.tab.you': {'en': 'You', 'ar': 'أنت'},
  'parent.switchChild': {'en': 'Switch child', 'ar': 'تبديل الطفل'},
  'parent.home.atSchool': {'en': 'At school today', 'ar': 'في المدرسة اليوم'},
  'parent.home.lateToday': {'en': 'Came late today', 'ar': 'تأخر اليوم'},
  'parent.home.absentToday': {'en': 'Absent today', 'ar': 'غائب اليوم'},
  'parent.home.excusedToday': {'en': 'Excused today', 'ar': 'غياب بعذر اليوم'},
  'parent.home.last30': {'en': 'Last 30 days', 'ar': 'آخر 30 يومًا'},
  'parent.home.busSee': {'en': 'Live map', 'ar': 'الخريطة'},
  'parent.home.busNote': {'en': 'See where the bus is', 'ar': 'اعرف مكان الحافلة'},
  'parent.home.homework': {'en': 'Homework', 'ar': 'الواجبات'},
  'parent.home.upcoming': {'en': 'Coming up', 'ar': 'القادمة'},
  'parent.grades.average': {'en': 'Average of subjects', 'ar': 'معدل المواد'},
  'parent.home.quick': {'en': 'Quick actions', 'ar': 'إجراءات سريعة'},
  'parent.home.askLeave': {'en': 'Ask for leave', 'ar': 'طلب إجازة'},
  'parent.home.askLeaveHint': {'en': 'Absence or early pickup', 'ar': 'غياب أو خروج مبكر'},
  'parent.home.bookMeeting': {'en': 'Book a meeting', 'ar': 'حجز اجتماع'},
  'parent.home.bookMeetingHint': {'en': 'Open times with {name}\'s teachers', 'ar': 'مواعيد معلمي {name} المتاحة'},
  'parent.home.addDocument': {'en': 'Add a document', 'ar': 'إضافة مستند'},
  'parent.home.addDocumentHint': {'en': 'To {name}\'s folder', 'ar': 'إلى ملف {name}'},
  'parent.home.messages': {'en': 'Messages', 'ar': 'الرسائل'},
  'parent.home.noUnread': {'en': 'Nothing new', 'ar': 'لا جديد'},
  'parent.home.unread': {'en': '{n} unread from school', 'ar': '{n} غير مقروءة من المدرسة'},
  'parent.home.summary': {'en': 'Daily summary', 'ar': 'الملخص اليومي'},
  'parent.home.needsYou': {'en': 'Needs you', 'ar': 'بانتظارك'},
  'parent.home.fees': {'en': 'Fees due', 'ar': 'رسوم مستحقة'},
  'parent.home.feesOwed': {'en': '{amount} still to pay', 'ar': '{amount} متبقية للدفع'},
  'parent.home.leaveWaiting': {'en': 'Leave requests', 'ar': 'طلبات الإجازة'},
  'parent.home.leaveWaitingN': {'en': '{n} waiting for the school', 'ar': '{n} بانتظار المدرسة'},
  'parent.home.meetingsBooked': {'en': 'Meetings', 'ar': 'الاجتماعات'},
  'parent.home.meetingsBookedN': {'en': '{n} booked', 'ar': '{n} محجوز'},
  'parent.keep': {'en': 'Keep it', 'ar': 'إبقاء'},
  'parent.new': {'en': 'New', 'ar': 'جديد'},
  'parent.add': {'en': 'Add', 'ar': 'إضافة'},
  'parent.requests.noneWaiting': {'en': 'Nothing waiting', 'ar': 'لا شيء بالانتظار'},
  'parent.requests.waitingN': {'en': '{n} waiting for the school', 'ar': '{n} بانتظار المدرسة'},
  'parent.requests.waiting': {'en': 'Waiting for the school', 'ar': 'بانتظار المدرسة'},
  'parent.requests.nothingWaiting': {'en': 'All answered', 'ar': 'تم الرد على الكل'},
  'parent.requests.all': {'en': 'All requests', 'ar': 'كل الطلبات'},
  'parent.requests.cancelAsk': {'en': 'Cancel this request?', 'ar': 'إلغاء هذا الطلب؟'},
  'parent.requests.cancel': {'en': 'Cancel request', 'ar': 'إلغاء الطلب'},
  'parent.status.waiting': {'en': 'Waiting', 'ar': 'بالانتظار'},
  'parent.status.approved': {'en': 'Approved', 'ar': 'موافق عليه'},
  'parent.status.rejected': {'en': 'Not approved', 'ar': 'غير موافق عليه'},
  'parent.status.cancelled': {'en': 'Cancelled', 'ar': 'ملغى'},
  'parent.status.booked': {'en': 'Booked', 'ar': 'محجوز'},
  'parent.meetings.booked': {'en': 'Meetings booked', 'ar': 'الاجتماعات المحجوزة'},
  'parent.meetings.openN': {'en': '{n} open times to book', 'ar': '{n} مواعيد متاحة للحجز'},
  'parent.meetings.meeting': {'en': 'Meeting with a teacher', 'ar': 'اجتماع مع معلم'},
  'parent.meetings.open': {'en': 'Open times', 'ar': 'المواعيد المتاحة'},
  'parent.meetings.cancelAsk': {'en': 'Cancel this meeting?', 'ar': 'إلغاء هذا الاجتماع؟'},
  'parent.meetings.cancel': {'en': 'Cancel meeting', 'ar': 'إلغاء الاجتماع'},
  'parent.docs.folder': {'en': 'Documents', 'ar': 'المستندات'},
  'parent.docs.hint': {'en': 'Report cards, medical notes, IDs', 'ar': 'الشهادات والتقارير الطبية والهويات'},
  'parent.docs.reportCard': {'en': 'Report card', 'ar': 'شهادة'},
  'parent.docs.medical': {'en': 'Medical', 'ar': 'طبي'},
  'parent.docs.id': {'en': 'ID', 'ar': 'هوية'},
  'parent.docs.certificate': {'en': 'Certificate', 'ar': 'شهادة تقدير'},
  'parent.docs.other': {'en': 'Other', 'ar': 'أخرى'},
  'parent.grades.wholeYear': {'en': 'Whole year', 'ar': 'السنة كاملة'},
  'parent.grades.averageOf': {'en': 'Average of {n} subjects', 'ar': 'معدل {n} مواد'},
  'parent.grades.subjects': {'en': 'Subjects', 'ar': 'المواد'},
  'parent.you.children': {'en': 'Children', 'ar': 'الأبناء'},
  'parent.you.showing': {'en': 'Shown in the app now', 'ar': 'المعروض الآن'},
  'parent.you.money': {'en': 'Money', 'ar': 'المالية'},
  'parent.you.feesFor': {'en': 'Fees for {name}', 'ar': 'رسوم {name}'},
  'parent.you.nothingOwed': {'en': 'Nothing to pay', 'ar': 'لا شيء للدفع'},
  'parent.you.settings': {'en': 'Settings', 'ar': 'الإعدادات'},
  'parent.you.language': {'en': 'Language', 'ar': 'اللغة'},

  // Student tabs
  'student.tab.home': {'en': 'My day', 'ar': 'يومي'},
  'student.tab.timetable': {'en': 'Timetable', 'ar': 'الجدول'},
  'student.tab.homework': {'en': 'Homework', 'ar': 'الواجبات'},
  'student.tab.resources': {'en': 'Resources', 'ar': 'المصادر'},
  'student.tab.grades': {'en': 'Grades', 'ar': 'الدرجات'},
  'student.tab.today': {'en': 'Today', 'ar': 'اليوم'},
  'student.tab.study': {'en': 'Study', 'ar': 'الدراسة'},
  'student.loadFailed': {'en': 'Could not load this. Check your connection.', 'ar': 'تعذّر التحميل. تحقّق من الاتصال.'},
  'student.hw.count': {'en': '{n} to do', 'ar': '{n} للإنجاز'},
  'student.hw.late': {'en': 'Late', 'ar': 'متأخرة'},
  'student.hw.today': {'en': 'Due today', 'ar': 'مستحقة اليوم'},
  'student.hw.tomorrow': {'en': 'Due tomorrow', 'ar': 'مستحقة غدًا'},
  'student.hw.thisWeek': {'en': 'This week', 'ar': 'هذا الأسبوع'},
  'student.hw.later': {'en': 'Later', 'ar': 'لاحقًا'},
  'classNews.today': {'en': 'Today', 'ar': 'اليوم'},
  'classNews.tomorrow': {'en': 'Tomorrow', 'ar': 'غدًا'},
  'classNews.yesterday': {'en': 'Yesterday', 'ar': 'أمس'},
  'classNews.inDays': {'en': 'In {n} days', 'ar': 'بعد {n} أيام'},
  'classNews.nextExam': {'en': 'Next exam', 'ar': 'الامتحان القادم'},
  'classNews.toStudy': {'en': 'To study', 'ar': 'المطلوب للامتحان'},
  'classNews.examsLeft': {'en': '{n} exams to go', 'ar': 'متبقٍ {n} امتحانات'},
  'classNews.allExams': {'en': 'All exams', 'ar': 'كل الامتحانات'},
  'classNews.afterThat': {'en': 'After that', 'ar': 'بعد ذلك'},
  'classNews.exams': {'en': 'Exams', 'ar': 'الامتحانات'},
  'classNews.noExams': {'en': 'No exams coming up.', 'ar': 'لا توجد امتحانات قادمة.'},
  'classNews.noteToParents': {'en': 'Note to parents', 'ar': 'ملاحظة لأولياء الأمور'},
  'classNews.screenTitle': {'en': 'Classwork and exams', 'ar': 'الدروس والامتحانات'},
  'classNews.latest': {'en': 'From school', 'ar': 'من المدرسة'},
  'record.atSchool': {'en': '{name} at school', 'ar': '{name} في المدرسة'},
  'record.behavior': {'en': 'Behaviour notes', 'ar': 'ملاحظات السلوك'},
  'record.badges': {'en': 'Badges', 'ar': 'الأوسمة'},
  'record.attendance': {'en': 'Attendance', 'ar': 'الحضور'},
  'record.noNotes': {'en': 'No notes from teachers', 'ar': 'لا ملاحظات من المعلمين'},
  'record.noBadges': {'en': 'No badges yet', 'ar': 'لا أوسمة بعد'},
  'record.noBadgesYet': {'en': 'No badges yet. The school awards them for effort and good work.', 'ar': 'لا أوسمة بعد. تمنحها المدرسة على الجهد والعمل الجيد.'},
  'record.noAttendance': {'en': 'No attendance taken yet', 'ar': 'لم يُسجَّل الحضور بعد'},
  'record.allPresent': {'en': 'Present every day', 'ar': 'حاضر كل يوم'},
  'record.lateAbsent': {'en': '{late} late · {absent} absent', 'ar': 'متأخر {late} · غائب {absent}'},
  'record.lastDays': {'en': 'Last {n} school days', 'ar': 'آخر {n} يوم دراسي'},
  'record.missedDays': {'en': 'Absent, late or excused', 'ar': 'الغياب والتأخير والأعذار'},
  'record.present': {'en': 'Present', 'ar': 'حاضر'},
  'record.absent': {'en': 'Absent', 'ar': 'غائب'},
  'record.late': {'en': 'Late', 'ar': 'متأخر'},
  'record.excused': {'en': 'Excused', 'ar': 'بعذر'},
  'record.positive': {'en': 'Good', 'ar': 'إيجابية'},
  'record.negative': {'en': 'Needs attention', 'ar': 'تحتاج انتباه'},
  'record.neutral': {'en': 'Note', 'ar': 'ملاحظة'},
  'record.earnedOn': {'en': 'Earned {date}', 'ar': 'حصل عليه {date}'},
  'record.points': {'en': '{n} points', 'ar': '{n} نقطة'},
  'student.home.badges': {'en': 'Badges', 'ar': 'الأوسمة'},
  'student.grades.overallChip': {'en': 'Overall {n}%', 'ar': 'المعدل {n}%'},
  'student.home.chipNow': {'en': 'In class · {subject}', 'ar': 'في الحصة · {subject}'},
  'student.home.chipNext': {'en': 'Next: {subject} at {time}', 'ar': 'التالية: {subject} الساعة {time}'},
  'student.home.chipBreak': {'en': 'Break · {subject} next', 'ar': 'استراحة · بعدها {subject}'},
  'student.home.chipDone': {'en': 'Classes done for today', 'ar': 'انتهت حصص اليوم'},
  'student.home.chipNone': {'en': 'No classes today', 'ar': 'لا حصص اليوم'},
  'student.home.today': {'en': 'Today', 'ar': 'اليوم'},
  'student.home.week': {'en': 'Week', 'ar': 'الأسبوع'},
  'student.home.term': {'en': 'Term', 'ar': 'الفصل'},
  'student.home.due': {'en': 'due', 'ar': 'مطلوبة'},
  'student.home.nextHw': {'en': 'Next: {title}', 'ar': 'التالي: {title}'},
  'student.home.noHw': {'en': 'Nothing due', 'ar': 'لا واجبات'},
  'student.home.badgesLatest': {'en': 'Latest: {name}', 'ar': 'الأحدث: {name}'},
  'student.home.bus': {'en': 'Bus', 'ar': 'الحافلة'},
  'student.home.busHomeAt': {'en': 'Home around {time}', 'ar': 'الوصول للبيت حوالي {time}'},
  'student.home.levelPoints': {'en': '{n} points', 'ar': '{n} نقطة'},
  'classNews.seeAll': {'en': 'See all', 'ar': 'عرض الكل'},
  'classNews.empty': {
    'en': 'Nothing from school yet. What the class studied each day and the exam schedule show here when the school sends them.',
    'ar': 'لا شيء من المدرسة بعد. يظهر هنا ما درسه الصف كل يوم وجدول الامتحانات عندما ترسلها المدرسة.',
  },
  'student.home.breakNow': {'en': 'Break now · class {n} next', 'ar': 'استراحة الآن · بعدها الحصة {n}'},
  'student.home.lunchNow': {'en': 'Lunch break · class {n} next', 'ar': 'استراحة الغداء · بعدها الحصة {n}'},
  'student.tt.today': {'en': "Today's classes", 'ar': 'حصص اليوم'},
  'student.tt.now': {'en': 'Now', 'ar': 'الآن'},
  'student.tt.byDay': {'en': 'Day', 'ar': 'اليوم'},
  'student.tt.week': {'en': 'Week', 'ar': 'الأسبوع'},
  'student.tt.weekTitle': {'en': 'This week', 'ar': 'جدول الأسبوع'},
  'student.tt.tomorrow': {'en': 'Tomorrow', 'ar': 'غدًا'},
  'student.tt.todayShort': {'en': 'Today', 'ar': 'اليوم'},
  'student.tt.bag': {
    'en': 'Pack your bag for {day} the night before. Tap a day to see its times.',
    'ar': 'جهّز حقيبتك ليوم {day} من الليلة السابقة. اضغط على يوم لترى أوقاته.',
  },
  'student.grades.basis': {'en': 'From {n} assessments in {subjects} subjects', 'ar': 'من {n} تقييمًا في {subjects} مواد'},
  'student.study.count': {'en': '{n} materials from your teachers', 'ar': '{n} مواد من معلميك'},
  'student.study.general': {'en': 'General', 'ar': 'عام'},
  'student.study.video': {'en': 'Video', 'ar': 'فيديو'},
  'student.study.link': {'en': 'Link', 'ar': 'رابط'},
  'student.study.document': {'en': 'Document', 'ar': 'مستند'},
  'student.study.file': {'en': 'File', 'ar': 'ملف'},
  'student.study.open': {'en': 'Opens outside the app', 'ar': 'يفتح خارج التطبيق'},
  'student.home.hi': {'en': 'Hi {name}', 'ar': 'مرحبًا {name}'},
  'student.home.nowClass': {'en': 'Now · class {n} of {of}', 'ar': 'الآن · الحصة {n} من {of}'},
  'student.home.firstClass': {'en': 'First class', 'ar': 'أول حصة'},
  'student.home.nextAfterBreak': {'en': 'Break · class {n} next', 'ar': 'استراحة · الحصة {n} بعدها'},
  'student.home.left': {'en': 'left', 'ar': 'متبقي'},
  'student.home.toStart': {'en': 'to start', 'ar': 'حتى تبدأ'},
  'student.home.leftLabel': {'en': 'Time left in this class', 'ar': 'الوقت المتبقي من الحصة'},
  'student.home.startsLabel': {'en': 'Time until the class starts', 'ar': 'الوقت حتى تبدأ الحصة'},
  'student.home.firstOn': {'en': '{day} · first class at {time}', 'ar': '{day} · أول حصة الساعة {time}'},
  'student.home.classesCount': {'en': '{n} classes · done {time}', 'ar': '{n} حصص · تنتهي {time}'},
  'student.home.noClasses': {'en': 'No classes in the timetable yet', 'ar': 'لا توجد حصص في الجدول بعد'},
  'student.home.homework': {'en': 'Homework', 'ar': 'الواجبات'},
  'student.home.seeAll': {'en': 'See all {n}', 'ar': 'عرض الكل ({n})'},
  'student.home.allDone': {'en': 'Nothing due right now', 'ar': 'لا واجبات مستحقة الآن'},
  'student.home.dueToday': {'en': 'Today', 'ar': 'اليوم'},
  'student.home.dueTomorrow': {'en': 'Tomorrow', 'ar': 'غدًا'},
  'student.home.late': {'en': 'Late', 'ar': 'متأخر'},
  'student.home.progress': {'en': 'My progress', 'ar': 'تقدّمي'},
  'student.home.streak': {'en': 'Streak', 'ar': 'التتابع'},
  'student.home.days': {'en': '{n} days', 'ar': '{n} أيام'},
  'student.home.attendance': {'en': 'Attendance, 30 days', 'ar': 'الحضور، 30 يومًا'},
  'student.home.level': {'en': 'Level {n}', 'ar': 'المستوى {n}'},
  'student.home.points': {'en': 'points', 'ar': 'نقطة'},
  'student.home.grades': {'en': 'Grades', 'ar': 'الدرجات'},
  'student.home.overall': {'en': 'overall', 'ar': 'المعدل'},
  'student.home.busHome': {'en': '{bus} home at {time}', 'ar': '{bus} إلى البيت الساعة {time}'},
  'student.home.busFrom': {'en': 'From {stop} · shown live during the trip', 'ar': 'من {stop} · تظهر مباشرة أثناء الرحلة'},

  // Grades view
  'grades.overall': {'en': 'Overall', 'ar': 'المعدل العام'},
  'grades.subjects': {'en': 'Subjects', 'ar': 'المواد'},
  'grades.empty': {'en': 'No grades recorded yet.', 'ar': 'لا توجد درجات مسجّلة بعد.'},
  'grades.assessments': {'en': 'assessments', 'ar': 'تقييم'},
  'grades.wholeYear': {'en': 'Whole year', 'ar': 'السنة كاملة'},
  'grades.total': {'en': 'Total {score} of {max}', 'ar': 'المجموع {score} من {max}'},
  'grades.outOf': {'en': '{score} of {max}', 'ar': '{score} من {max}'},
  'exam.kind.FIRST_MONTH': {'en': 'First month exam', 'ar': 'امتحان الشهر الأول'},
  'exam.kind.SECOND_MONTH': {'en': 'Second month exam', 'ar': 'امتحان الشهر الثاني'},
  'exam.kind.PARTICIPATION': {'en': 'Participation marks', 'ar': 'علامات المشاركة للفصل'},
  'exam.kind.FINAL': {'en': 'Final exam', 'ar': 'الامتحان النهائي'},
  'grades.selectChild': {'en': 'Select a child to view grades.', 'ar': 'اختر طفلًا لعرض الدرجات.'},

  // Teacher tabs
  'teacher.tab.today': {'en': 'Today', 'ar': 'اليوم'},
  'teacher.tab.classes': {'en': 'Classes', 'ar': 'الصفوف'},
  'teacher.tab.homework': {'en': 'Homework', 'ar': 'الواجبات'},
  'teacher.tab.messages': {'en': 'Messages', 'ar': 'الرسائل'},
  'teacher.tab.account': {'en': 'You', 'ar': 'أنت'},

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
    'ar': 'لم تُسند إليك صفوف بعد. تواصل مع إدارة المدرسة.',
  },
  'teacher.students': {'en': 'students', 'ar': 'طالب'},
  'teacher.classTeacher': {'en': 'Class teacher', 'ar': 'مربّي الصف'},
  'teacher.attendance': {'en': 'Attendance', 'ar': 'الحضور'},
  'teacher.homework': {'en': 'Homework', 'ar': 'الواجبات'},
  'teacher.grades': {'en': 'Grades', 'ar': 'الدرجات'},
  'teacher.setHomework': {'en': 'Set homework', 'ar': 'إضافة واجب'},
  'teacher.noHomework': {
    'en': 'No homework for this class yet.',
    'ar': 'لا توجد واجبات لهذا الصف بعد.',
  },
  'teacher.due': {'en': 'Due', 'ar': 'الموعد'},
  'handIn.title': {'en': 'Who handed in', 'ar': 'من سلّم الواجب'},
  'handIn.open': {'en': 'Mark who handed in', 'ar': 'سجّل من سلّم الواجب'},
  'handIn.HANDED_IN': {'en': 'Handed in', 'ar': 'سلّم'},
  'handIn.LATE': {'en': 'Late', 'ar': 'متأخر'},
  'handIn.MISSING': {'en': 'Missing', 'ar': 'لم يسلّم'},
  'handIn.EXCUSED': {'en': 'Excused', 'ar': 'معذور'},
  'handIn.allHandedIn': {'en': 'Everyone handed in', 'ar': 'الجميع سلّموا'},
  'handIn.marked': {'en': '{n} of {total} marked', 'ar': 'تم تسجيل {n} من {total}'},
  'handIn.notDueYet': {
    'en': 'Not due yet. You can mark students missing from the due date.',
    'ar': 'لم يحن موعد التسليم بعد. يمكنك تسجيل من لم يسلّم ابتداءً من موعد التسليم.',
  },
  'handIn.parentsTold': {
    'en': 'Parents of students marked missing get a message once.',
    'ar': 'يصل لأولياء أمور من لم يسلّم إشعار واحد.',
  },
  'handIn.parentNotified': {'en': 'Parent told', 'ar': 'تم إبلاغ ولي الأمر'},
  'handIn.saved': {
    'en': 'Saved. {n} parents told.',
    'ar': 'تم الحفظ. تم إبلاغ {n} من أولياء الأمور.',
  },
  'handIn.savedNoParents': {'en': 'Saved.', 'ar': 'تم الحفظ.'},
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
    'ar': 'أضف المادة واسم التقييم والعلامة القصوى.',
  },
  'teacher.scoreRange': {
    'en': 'Each score must be between 0 and the maximum.',
    'ar': 'يجب أن تكون كل علامة بين 0 والعلامة القصوى.',
  },
  'teacher.enterAScore': {'en': 'Enter at least one score.', 'ar': 'أدخل علامة واحدة على الأقل.'},
  'teacher.messageClass': {'en': 'Message the class', 'ar': 'مراسلة الصف'},
  'teacher.newMessage': {'en': 'New message', 'ar': 'رسالة جديدة'},
  'teacher.inbox': {'en': 'Inbox', 'ar': 'الوارد'},

  // Teacher app redesign (Today, Classes, Homework, Messages, You)
  'teacher.goodMorning': {'en': 'Good morning', 'ar': 'صباح الخير'},
  'teacher.goodAfternoon': {'en': 'Good afternoon', 'ar': 'مساء الخير'},
  'teacher.goodEvening': {'en': 'Good evening', 'ar': 'مساء الخير'},
  'teacher.backToToday': {'en': 'back to today', 'ar': 'العودة إلى اليوم'},
  'teacher.nowPeriod': {
    'en': 'Now · period {n} · {from} to {to}',
    'ar': 'الآن · الحصة {n} · من {from} إلى {to}',
  },
  'teacher.nextPeriod': {
    'en': 'Next · period {n} · {from} to {to}',
    'ar': 'التالية · الحصة {n} · من {from} إلى {to}',
  },
  'teacher.minutesLeft': {'en': '{n} minutes left', 'ar': 'بقي {n} دقيقة'},
  'teacher.startsIn': {'en': 'Starts in {n} minutes', 'ar': 'تبدأ بعد {n} دقيقة'},
  'teacher.takeAttendance': {'en': 'Take attendance', 'ar': 'سجّل الحضور'},
  'teacher.attendanceTaken': {'en': 'Attendance taken', 'ar': 'تم تسجيل الحضور'},
  'teacher.marks': {'en': 'Marks', 'ar': 'العلامات'},
  'teacher.behaviour': {'en': 'Behaviour', 'ar': 'السلوك'},
  'teacher.todaysLessons': {'en': 'Today\'s lessons', 'ar': 'حصص اليوم'},
  'teacher.lessons': {'en': 'Lessons', 'ar': 'الحصص'},
  'teacher.lessonCount': {'en': '{n} lessons', 'ar': '{n} حصص'},
  'teacher.freeGap': {'en': 'Free · {from} to {to}', 'ar': 'فراغ · من {from} إلى {to}'},
  'teacher.taken': {'en': 'Taken', 'ar': 'تم التسجيل'},
  'teacher.homeworkToCheck': {'en': 'Homework to check', 'ar': 'واجبات للتصحيح'},
  'teacher.markedOf': {'en': '{n} of {total} marked', 'ar': 'تم تسجيل {n} من {total}'},
  'teacher.dueToday': {'en': 'due today', 'ar': 'موعده اليوم'},
  'teacher.dueYesterday': {'en': 'due yesterday', 'ar': 'كان موعده أمس'},
  'teacher.dueTomorrow': {'en': 'due tomorrow', 'ar': 'موعده غدًا'},
  'teacher.dueOn': {'en': 'due {day}', 'ar': 'موعده {day}'},
  'teacher.more': {'en': 'More', 'ar': 'المزيد'},
  'teacher.delete': {'en': 'Delete', 'ar': 'حذف'},
  'teacher.cancel': {'en': 'Cancel', 'ar': 'إلغاء'},
  'teacher.classesChip': {
    'en': '{n} classes · {students} students',
    'ar': '{n} صفوف · {students} طالب',
  },
  'teacher.studentCount': {'en': '{n} students', 'ar': '{n} طالب'},
  'teacher.nextToday': {
    'en': 'Next: today {time} · {subject}',
    'ar': 'التالية: اليوم {time} · {subject}',
  },
  'teacher.studentsTitle': {'en': 'Students', 'ar': 'الطلاب'},
  'teacher.periodOnDay': {'en': 'Period {n} · {day}', 'ar': 'الحصة {n} · {day}'},
  'teacher.periodN': {'en': 'Period {n}', 'ar': 'الحصة {n}'},
  'teacher.present': {'en': 'present', 'ar': 'حاضر'},
  'teacher.nLate': {'en': '{n} late', 'ar': '{n} متأخر'},
  'teacher.nAbsent': {'en': '{n} absent', 'ar': '{n} غائب'},
  'teacher.nExcused': {'en': '{n} excused', 'ar': '{n} معذور'},
  'teacher.notSavedYet': {'en': 'not saved yet', 'ar': 'لم يُحفظ بعد'},
  'teacher.saved': {'en': 'saved', 'ar': 'محفوظ'},
  'teacher.confirmAbsentTitle': {
    'en': 'Mark {n} absent?',
    'ar': 'تسجيل غياب هؤلاء الطلاب ({n})؟',
  },
  'teacher.confirmAbsentToday': {
    'en':
        'Check the names. Their parents are told in 10 minutes. If you fix a mark before then, nothing is sent.',
    'ar':
        'تأكد من الأسماء. يصل تنبيه الغياب إلى أولياء الأمور بعد 10 دقائق، وإذا صحّحت التسجيل قبل ذلك فلن يُرسل شيء.',
  },
  'teacher.confirmAbsentOtherDay': {
    'en': 'Check the names. This is not today, so no parent is told.',
    'ar': 'تأكد من الأسماء. هذا ليس اليوم، لذلك لن يُبلَّغ أي وليّ أمر.',
  },
  'teacher.confirmAbsentYes': {'en': 'Yes, absent', 'ar': 'نعم، غائبون'},
  'teacher.confirmAbsentBack': {'en': 'Go back', 'ar': 'رجوع'},
  'teacher.tapAWord': {'en': 'Tap a word for each student', 'ar': 'اختر حالة لكل طالب'},
  'teacher.day': {'en': 'Day', 'ar': 'اليوم'},
  'teacher.new': {'en': 'New', 'ar': 'جديد'},
  'teacher.homeworkWhoSees': {
    'en': 'Students and their parents see it in their apps',
    'ar': 'يراه الطلاب وأولياء أمورهم في تطبيقاتهم',
  },
  'teacher.toCheck': {'en': 'To check', 'ar': 'للتصحيح'},
  'teacher.comingUp': {'en': 'Coming up', 'ar': 'القادمة'},
  'teacher.earlier': {'en': 'Earlier', 'ar': 'السابقة'},
  'teacher.deleteHomeworkQ': {
    'en': 'Delete the homework "{title}"? Students and parents will no longer see it.',
    'ar': 'هل تريد حذف الواجب "{title}"؟ لن يراه الطلاب وأولياء الأمور بعد الآن.',
  },
  'teacher.allMyClasses': {'en': 'All my classes', 'ar': 'كل صفوفي'},
  'teacher.waitingToCheck': {'en': '{n} waiting to be checked', 'ar': '{n} بانتظار التصحيح'},
  'teacher.allChecked': {'en': 'Nothing waiting to be checked', 'ar': 'لا يوجد ما ينتظر التصحيح'},
  'teacher.dueThisWeek': {'en': 'Due this week', 'ar': 'مستحقة هذا الأسبوع'},
  'teacher.inClasses': {'en': 'In {n} classes', 'ar': 'في {n} صفوف'},
  'teacher.pickClass': {'en': 'Which class?', 'ar': 'أي صف؟'},
  'teacher.exams': {'en': 'Exams', 'ar': 'الامتحانات'},
  'teacher.ofExamsEntered': {'en': 'of {n} exams entered', 'ar': 'من {n} امتحانات مُدخلة'},
  'teacher.parentsSeeMarks': {
    'en': 'Parents see marks once saved',
    'ar': 'يرى أولياء الأمور العلامات بعد الحفظ',
  },
  'teacher.noExamsForGrade': {
    'en': 'The school has not switched on any exams for this grade.',
    'ar': 'لم تفعّل المدرسة أي امتحان لهذا الصف.',
  },
  'teacher.outOf': {'en': 'out of {n}', 'ar': 'من {n}'},
  'teacher.outOfLabel': {'en': 'Out of', 'ar': 'من'},
  'teacher.enterMarks': {'en': 'Enter marks', 'ar': 'إدخال العلامات'},
  'teacher.marksEntered': {'en': 'Marks entered', 'ar': 'العلامات المُدخلة'},
  'teacher.allEntered': {'en': 'All entered', 'ar': 'مكتملة'},
  'teacher.notStarted': {'en': 'Not started', 'ar': 'لم تبدأ'},
  'teacher.nOfTotal': {'en': '{n} of {total}', 'ar': '{n} من {total}'},
  'teacher.newMark': {'en': 'New mark', 'ar': 'علامة جديدة'},
  'teacher.markFor': {'en': 'Mark for', 'ar': 'العلامة لـ'},
  'teacher.entered': {'en': 'Entered', 'ar': 'المُدخلة'},
  'teacher.ofN': {'en': 'of {n}', 'ar': 'من {n}'},
  'teacher.writeNote': {'en': 'Write a note', 'ar': 'اكتب ملاحظة'},
  'teacher.onlyParentsRead': {
    'en': 'Only the student\'s parents read it',
    'ar': 'يقرؤها أولياء أمر الطالب فقط',
  },
  'teacher.myNotes': {'en': 'My notes, last 30 days', 'ar': 'ملاحظاتي، آخر 30 يومًا'},
  'teacher.noNotes': {
    'en': 'You have not written any notes in this class lately.',
    'ar': 'لم تكتب ملاحظات في هذا الصف مؤخرًا.',
  },
  'teacher.deleteNoteQ': {
    'en': 'Delete this note? Parents will no longer see it.',
    'ar': 'هل تريد حذف هذه الملاحظة؟ لن يراها أولياء الأمور بعد الآن.',
  },
  'teacher.fillNote': {
    'en': 'Pick a student and write what happened.',
    'ar': 'اختر طالبًا واكتب ما حدث.',
  },
  'teacher.student': {'en': 'Student', 'ar': 'الطالب'},
  'teacher.whatHappened': {'en': 'What happened', 'ar': 'ماذا حدث'},
  'teacher.points': {'en': 'Points', 'ar': 'النقاط'},
  'teacher.fewerPoints': {'en': 'Fewer points', 'ar': 'نقاط أقل'},
  'teacher.morePoints': {'en': 'More points', 'ar': 'نقاط أكثر'},
  'teacher.toClassesAndParents': {
    'en': 'To classes and parents',
    'ar': 'إلى الصفوف وأولياء الأمور',
  },
  'teacher.newFromSchool': {'en': '{n} new from the school', 'ar': '{n} جديدة من المدرسة'},
  'teacher.writeToClass': {'en': 'Write to a class', 'ar': 'راسل صفًا'},
  'teacher.studentsAndParentsGetIt': {
    'en': 'Students and their parents get it',
    'ar': 'يصلهم الطلاب وأولياء أمورهم',
  },
  'teacher.role': {'en': 'Teacher', 'ar': 'معلّم'},
  'teacher.myClasses': {'en': 'My classes', 'ar': 'صفوفي'},
  'teacher.settings': {'en': 'Settings', 'ar': 'الإعدادات'},
  'teacher.language': {'en': 'Language', 'ar': 'اللغة'},
  'attendance.status.PRESENT': {'en': 'Present', 'ar': 'حاضر'},
  'attendance.status.LATE': {'en': 'Late', 'ar': 'متأخر'},
  'attendance.status.ABSENT': {'en': 'Absent', 'ar': 'غائب'},
  'attendance.status.EXCUSED': {'en': 'Excused', 'ar': 'معذور'},
  'behaviour.POSITIVE': {'en': 'Good', 'ar': 'إيجابية'},
  'behaviour.NEGATIVE': {'en': 'Needs work', 'ar': 'تحتاج تحسين'},
  'behaviour.NEUTRAL': {'en': 'Note', 'ar': 'ملاحظة'},
  'exam.FIRST_MONTH': {'en': 'First month exam', 'ar': 'امتحان الشهر الأول'},
  'exam.SECOND_MONTH': {'en': 'Second month exam', 'ar': 'امتحان الشهر الثاني'},
  'exam.PARTICIPATION': {'en': 'Participation marks', 'ar': 'علامات المشاركة للفصل'},
  'exam.FINAL': {'en': 'Final exam', 'ar': 'الامتحان النهائي'},

  // Messages: announcements from the school, class messages and notices (Parent, Student, Teacher)
  'messages.title': {'en': 'Messages', 'ar': 'الرسائل'},
  'messages.markAllRead': {'en': 'Mark all read', 'ar': 'تحديد الكل كمقروء'},
  'messages.empty': {
    'en': 'No messages yet. Announcements from the school will appear here.',
    'ar': 'لا توجد رسائل بعد. ستظهر هنا إعلانات المدرسة.',
  },
  'messages.unread': {'en': 'Unread', 'ar': 'غير مقروءة'},
  'messages.announcement': {'en': 'Announcement', 'ar': 'إعلان'},
  'messages.notice': {'en': 'Notice', 'ar': 'تنبيه'},
  'teacher.sent': {'en': 'Sent', 'ar': 'المرسلة'},
  'teacher.noSent': {'en': 'You have not sent any messages yet.', 'ar': 'لم ترسل أي رسائل بعد.'},
  'teacher.toClass': {'en': 'To class', 'ar': 'إلى الصف'},
  'teacher.messageAudience': {
    'en': 'Students in this class and their parents will get this message.',
    'ar': 'سيصل هذا الإشعار إلى طلاب الصف وأولياء أمورهم.',
  },
  'teacher.messageTitle': {'en': 'Subject line', 'ar': 'العنوان'},
  'teacher.messageBody': {'en': 'Message', 'ar': 'الرسالة'},
  'teacher.send': {'en': 'Send', 'ar': 'إرسال'},
  'teacher.sending': {'en': 'Sending…', 'ar': 'جارٍ الإرسال…'},
  'teacher.messageSent': {'en': 'Message sent', 'ar': 'تم إرسال الرسالة'},
  'teacher.sendFailed': {'en': 'Could not send. Try again.', 'ar': 'تعذّر الإرسال. حاول مجددًا.'},
  'teacher.fillMessage': {
    'en': 'Choose a class and write a subject line and a message.',
    'ar': 'اختر الصف واكتب العنوان والرسالة.',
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
    'ar': 'لا يوجد أبناء مرتبطون بحسابك بعد.',
  },
  'empty.noTimetable': {'en': 'No timetable yet.', 'ar': 'لا يوجد جدول بعد.'},
  'empty.noHomework': {'en': 'No homework. Enjoy! 🎉', 'ar': 'لا توجد واجبات. استمتع! 🎉'},
  'empty.noResources': {'en': 'No resources yet.', 'ar': 'لا توجد مصادر بعد.'},
  'empty.noNotifications': {'en': 'No notifications.', 'ar': 'لا توجد إشعارات.'},
  'empty.noRequests': {
    'en': 'No leave or absence requests yet.',
    'ar': 'لا توجد طلبات إجازة أو غياب بعد.',
  },
  'empty.noBookings': {'en': 'No bookings yet.', 'ar': 'لا توجد حجوزات بعد.'},
  'empty.noOpenSlots': {'en': 'No open slots right now.', 'ar': 'لا توجد مواعيد متاحة حاليًا.'},
  'empty.noDocuments': {
    'en': 'No documents for this child yet.',
    'ar': 'لا توجد مستندات لهذا الطفل بعد.',
  },
  'empty.noSections': {
    'en': 'No classrooms found for this school.',
    'ar': 'لا توجد شُعب لهذه المدرسة.',
  },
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
    'ar': 'اختر التواريخ وأضف سببًا.',
  },
  'requests.submitFailed': {
    'en': 'Could not submit the request. Try again.',
    'ar': 'تعذّر إرسال الطلب. حاول مجددًا.',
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
    'ar': 'تم الحفظ محليًا — ستتم المزامنة عند الاتصال.',
  },
  'class.pendingSync': {'en': 'mark(s) waiting to sync', 'ar': 'علامة بانتظار المزامنة'},

  // Account
  'account.roles': {'en': 'Roles', 'ar': 'الأدوار'},
  'account.school': {'en': 'School', 'ar': 'المدرسة'},

  // Live bus (parents and students)
  'bus.tab': {'en': 'Bus', 'ar': 'الحافلة'},
  'bus.onTheWay': {'en': 'On the way', 'ar': 'في الطريق'},
  'bus.waitingSignal': {'en': 'Waiting for signal', 'ar': 'بانتظار الإشارة'},
  'bus.notOnTrip': {'en': 'Not on a trip now', 'ar': 'ليست في رحلة الآن'},
  'bus.notOnTripHint': {
    'en': 'You will see the bus here as soon as the driver starts the trip.',
    'ar': 'ستظهر الحافلة هنا فور بدء السائق للرحلة.',
  },
  'bus.updatedSecs': {'en': 'Updated {n} s ago', 'ar': 'آخر تحديث قبل {n} ث'},
  'bus.updatedMins': {'en': 'Updated {n} min ago', 'ar': 'آخر تحديث قبل {n} د'},
  'bus.fromStop': {'en': 'About {d} from your stop', 'ar': 'على بعد {d} تقريبًا من محطتك'},
  'bus.km': {'en': '{n} km', 'ar': '{n} كم'},
  'bus.m': {'en': '{n} m', 'ar': '{n} م'},
  'bus.yourStop': {'en': 'Your stop', 'ar': 'محطتك'},
  'bus.pickupAt': {'en': 'Pickup {t}', 'ar': 'الصعود {t}'},
  'bus.route': {'en': 'Route', 'ar': 'المسار'},
  // One morning trip carries everyone; the afternoon has a 1st and a 2nd trip (owner, 26 Dec).
  'bus.morning': {'en': 'Morning trip', 'ar': 'رحلة الصباح'},
  'bus.round1': {'en': 'Afternoon 1st trip', 'ar': 'رحلة العودة الأولى'},
  'bus.round2': {'en': 'Afternoon 2nd trip', 'ar': 'رحلة العودة الثانية'},
  'bus.roundBoth': {'en': 'Both afternoon trips', 'ar': 'رحلتا العودة'},
  'bus.notAssigned': {'en': 'Not on a school bus route', 'ar': 'غير مسجّل في مسار حافلة مدرسية'},
  'bus.notAssignedHint': {
    'en': 'If this is wrong, ask the school office to add the route.',
    'ar': 'إذا كان هذا غير صحيح، اطلب من إدارة المدرسة إضافة المسار.',
  },
  'bus.unavailable': {
    'en': 'Bus tracking is not turned on at your school.',
    'ar': 'تتبّع الحافلات غير مفعّل في مدرستك.',
  },
  'bus.privacy': {
    'en': 'The bus location is shared only during a trip.',
    'ar': 'يُشارَك موقع الحافلة أثناء الرحلة فقط.',
  },

  // Munaxa Driver
  'driver.hello': {'en': 'Hello, {name}', 'ar': 'مرحبًا، {name}'},
  'driver.goodMorning': {'en': 'Good morning, {name}', 'ar': 'صباح الخير، {name}'},
  'driver.goodAfternoon': {'en': 'Good afternoon, {name}', 'ar': 'مساء الخير، {name}'},
  'driver.tab.trip': {'en': 'Trip', 'ar': 'الرحلة'},
  'driver.tab.route': {'en': 'Route', 'ar': 'المسار'},
  'driver.tab.you': {'en': 'You', 'ar': 'أنت'},
  'driver.morning': {'en': 'Morning', 'ar': 'الصباح'},
  'driver.afternoon': {'en': 'Afternoon', 'ar': 'العودة'},
  'driver.trip1': {'en': '1st trip', 'ar': 'الرحلة الأولى'},
  'driver.trip2': {'en': '2nd trip', 'ar': 'الرحلة الثانية'},
  'driver.morningTrip': {'en': 'Morning trip', 'ar': 'رحلة الصباح'},
  'driver.afternoonTrip1': {'en': 'Afternoon · 1st trip', 'ar': 'العودة · الرحلة الأولى'},
  'driver.afternoonTrip2': {'en': 'Afternoon · 2nd trip', 'ar': 'العودة · الرحلة الثانية'},
  'driver.pickups': {'en': 'Pickups', 'ar': 'محطات الصعود'},
  'driver.dropoffs': {'en': 'Drop-offs', 'ar': 'محطات النزول'},
  'driver.firstPickup': {'en': 'first pickup {t}', 'ar': 'أول صعود {t}'},
  'driver.leavesSchool': {'en': 'leaves school {t}', 'ar': 'تغادر المدرسة {t}'},
  'driver.onTripLabel': {'en': 'On trip for', 'ar': 'في الرحلة منذ'},
  'driver.minUnit': {'en': 'min', 'ar': 'د'},
  'driver.hourUnit': {'en': 'h', 'ar': 'س'},
  'driver.sharingSent': {
    'en': 'Sharing location · sent {n} s ago',
    'ar': 'مشاركة الموقع · أُرسل قبل {n} ث',
  },
  'driver.noSignal': {
    'en': 'No signal · {n} places saved, sent when back',
    'ar': 'لا إشارة · {n} موقعًا محفوظًا، تُرسل عند عودتها',
  },
  'driver.role': {'en': 'Driver', 'ar': 'سائق'},
  'driver.myBus': {'en': 'My bus', 'ar': 'حافلتي'},
  'driver.settings': {'en': 'Settings', 'ar': 'الإعدادات'},
  'driver.language': {'en': 'Language', 'ar': 'اللغة'},
  'driver.signOutAfterTrip': {'en': 'End the trip first', 'ar': 'أنهِ الرحلة أولًا'},
  'driver.busesToday': {'en': '{n} buses are yours', 'ar': '{n} حافلات مخصّصة لك'},
  'driver.busyShort': {'en': 'Another driver is on it', 'ar': 'سائق آخر يقودها'},
  'driver.tripsADay': {'en': '{n} stops · {t} trips a day', 'ar': '{n} محطات · {t} رحلات يوميًا'},
  'driver.yourBus': {'en': 'Your bus', 'ar': 'حافلتك'},
  'driver.chooseBus': {'en': 'Choose your bus', 'ar': 'اختر حافلتك'},
  'driver.stops': {'en': '{n} stops', 'ar': '{n} محطات'},
  'driver.whichTrip': {'en': 'Which trip?', 'ar': 'أي رحلة؟'},
  'driver.start': {'en': 'Start trip', 'ar': 'ابدأ الرحلة'},
  'driver.starting': {'en': 'Starting…', 'ar': 'جارٍ البدء…'},
  'driver.end': {'en': 'End trip', 'ar': 'أنهِ الرحلة'},
  'driver.ending': {'en': 'Ending…', 'ar': 'جارٍ الإنهاء…'},
  'driver.endConfirmTitle': {'en': 'End this trip?', 'ar': 'إنهاء هذه الرحلة؟'},
  'driver.endConfirmBody': {
    'en': 'Families will stop seeing the bus. Start a new trip for the next run.',
    'ar': 'لن يرى الأهالي الحافلة بعد ذلك. ابدأ رحلة جديدة للمشوار التالي.',
  },
  'driver.cancel': {'en': 'Keep driving', 'ar': 'متابعة القيادة'},
  'driver.sharing': {'en': 'Sharing location', 'ar': 'مشاركة الموقع'},
  'driver.onTripFor': {'en': 'On trip for {t}', 'ar': 'في الرحلة منذ {t}'},
  'driver.minutes': {'en': '{n} min', 'ar': '{n} د'},
  'driver.hoursMinutes': {'en': '{h} h {m} min', 'ar': '{h} س {m} د'},
  'driver.lastSent': {'en': 'Sent {n} s ago', 'ar': 'أُرسل قبل {n} ث'},
  'driver.waitingGps': {'en': 'Finding your location…', 'ar': 'جارٍ تحديد موقعك…'},
  'driver.offline': {
    'en': 'No signal. {n} positions will be sent when signal returns.',
    'ar': 'لا توجد إشارة. سيُرسل {n} موقعًا عند عودة الإشارة.',
  },
  'driver.privacy': {
    'en':
        'Your location is shared only while a trip is on, and stops by itself after 3 hours. Families of children on this bus see the bus, nothing else.',
    'ar':
        'يُشارَك موقعك أثناء الرحلة فقط، ويتوقف تلقائيًا بعد 3 ساعات. يرى أهالي طلاب هذه الحافلة موقع الحافلة فقط.',
  },
  'driver.noBus': {'en': 'No bus is assigned to you yet', 'ar': 'لم تُخصَّص لك حافلة بعد'},
  'driver.noBusHint': {
    'en': 'Ask the school office to assign you to a bus.',
    'ar': 'اطلب من إدارة المدرسة تخصيص حافلة لك.',
  },
  'driver.busy': {
    'en': 'Another driver is on a trip with this bus.',
    'ar': 'سائق آخر في رحلة بهذه الحافلة.',
  },
  'driver.openTrip': {
    'en': 'Your trip is still open. Continue sharing?',
    'ar': 'رحلتك ما زالت مفتوحة. متابعة المشاركة؟',
  },
  'driver.continue': {'en': 'Continue trip', 'ar': 'تابع الرحلة'},
  'driver.endedByServer': {
    'en': 'The trip was ended by the school office or after 3 hours. Sharing stopped.',
    'ar': 'أنهت إدارة المدرسة الرحلة أو انتهت بعد 3 ساعات. توقفت المشاركة.',
  },
  'driver.unavailable': {
    'en': 'Bus tracking is not available at your school. Sharing stopped.',
    'ar': 'تتبّع الحافلات غير متاح في مدرستك. توقفت المشاركة.',
  },
  'driver.startFailed': {
    'en': 'Could not start the trip. Check your internet and try again.',
    'ar': 'تعذّر بدء الرحلة. تحقّق من الإنترنت وحاول مرة أخرى.',
  },
  'driver.permissionTitle': {
    'en': 'Allow location to share the bus',
    'ar': 'اسمح بالموقع لمشاركة الحافلة',
  },
  'driver.permissionBody': {
    'en':
        'Munaxa Driver uses your location only during a trip, so families can see where the bus is.',
    'ar': 'يستخدم Munaxa Driver موقعك أثناء الرحلة فقط، ليرى الأهالي مكان الحافلة.',
  },
  'driver.permissionDenied': {
    'en': 'Location is turned off for Munaxa Driver. Turn it on in Settings.',
    'ar': 'الموقع متوقف لتطبيق Munaxa Driver. فعّله من الإعدادات.',
  },
  'driver.locationOff': {
    'en': 'Location is turned off on this phone. Turn it on to start.',
    'ar': 'خدمة الموقع متوقفة في هذا الهاتف. فعّلها للبدء.',
  },
  'driver.openSettings': {'en': 'Open Settings', 'ar': 'افتح الإعدادات'},
  'driver.notificationTitle': {'en': 'Munaxa Driver', 'ar': 'Munaxa Driver'},
  'driver.notificationText': {
    'en': 'Sharing the bus location with families',
    'ar': 'تتم مشاركة موقع الحافلة مع الأهالي',
  },
};

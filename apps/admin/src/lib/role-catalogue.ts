import type { RoleSummary } from './roles';

/**
 * What each ready-made School role is for, in one short line, and the area it sits in on the
 * Users and roles page (owner, 22 Dec 2026: "make users and roles as Munaxa Work"). The lines are
 * fixed text like Work's role catalogue; a role the school made itself has no line.
 */
export type RoleArea = 'school' | 'teaching' | 'office' | 'money' | 'staff' | 'transport' | 'apps';

export const ROLE_AREAS: readonly RoleArea[] = [
  'school',
  'teaching',
  'office',
  'money',
  'staff',
  'transport',
  'apps',
];

interface RoleInfo {
  area: RoleArea;
  en: string;
  ar: string;
}

const INFO: Record<string, RoleInfo> = {
  SchoolAdmin: {
    area: 'school',
    en: 'Everything in the school, including users, roles and settings.',
    ar: 'كل شيء في المدرسة، بما فيه المستخدمون والأدوار والإعدادات.',
  },
  Principal: {
    area: 'school',
    en: 'Runs the school: students, staff, attendance and reports.',
    ar: 'يدير المدرسة: الطلاب والموظفون والحضور والتقارير.',
  },
  VicePrincipal: {
    area: 'school',
    en: 'Helps run the school: attendance, grades, behaviour and staff.',
    ar: 'يساعد في إدارة المدرسة: الحضور والعلامات والسلوك والموظفون.',
  },
  Teacher: {
    area: 'teaching',
    en: 'Their own classes: register, homework, grades and behaviour.',
    ar: 'صفوفه فقط: الحضور والواجبات والعلامات والسلوك.',
  },
  Counselor: {
    area: 'teaching',
    en: 'Student behaviour, achievements and attendance.',
    ar: 'سلوك الطلاب وإنجازاتهم وحضورهم.',
  },
  Registrar: {
    area: 'office',
    en: 'Admissions and enrolment, with student and parent records.',
    ar: 'القبول والتسجيل، مع سجلات الطلاب وأولياء الأمور.',
  },
  Secretary: {
    area: 'office',
    en: 'Front office: students, parents, attendance and notices.',
    ar: 'المكتب الأمامي: الطلاب وأولياء الأمور والحضور والإعلانات.',
  },
  Receptionist: {
    area: 'office',
    en: 'Front desk: arrivals, cards and notices.',
    ar: 'الاستقبال: الوصول والبطاقات والإعلانات.',
  },
  Nurse: {
    area: 'office',
    en: 'Clinic visits and medical records.',
    ar: 'زيارات العيادة والسجلات الطبية.',
  },
  Librarian: {
    area: 'office',
    en: 'The library: books and loans.',
    ar: 'المكتبة: الكتب والإعارات.',
  },
  StoreKeeper: {
    area: 'office',
    en: 'Inventory: items and their movements.',
    ar: 'المخزون: الأصناف وحركتها.',
  },
  FinanceOfficer: {
    area: 'money',
    en: 'Fees, payments, receipts and payroll costs.',
    ar: 'الرسوم والدفعات والإيصالات وتكاليف الرواتب.',
  },
  Accountant: {
    area: 'money',
    en: 'Fees, payments, receipts and family accounts.',
    ar: 'الرسوم والدفعات والإيصالات وحسابات العائلات.',
  },
  HR: {
    area: 'staff',
    en: 'Staff records, leave, attendance and payroll preparation.',
    ar: 'سجلات الموظفين والإجازات والحضور وتحضير الرواتب.',
  },
  SalaryViewer: {
    area: 'staff',
    en: 'The only role that shows salaries.',
    ar: 'الدور الوحيد الذي يُظهر الرواتب.',
  },
  FleetAdmin: {
    area: 'transport',
    en: 'Buses, routes and drivers.',
    ar: 'الحافلات والمسارات والسائقون.',
  },
  BusSupervisor: {
    area: 'transport',
    en: 'The bus assistant: ticks the children on and off in the Driver app.',
    ar: 'مرافق الحافلة: يسجّل صعود الطلاب ونزولهم في تطبيق السائق.',
  },
  BusDriver: {
    area: 'transport',
    en: 'Their own bus route and trips.',
    ar: 'مسار حافلته ورحلاته فقط.',
  },
  Parent: {
    area: 'apps',
    en: 'The parent app: their own children only.',
    ar: 'تطبيق ولي الأمر: أبناؤه فقط.',
  },
  Student: {
    area: 'apps',
    en: 'The student app: their own school day.',
    ar: 'تطبيق الطالب: يومه الدراسي فقط.',
  },
};

/** The area a role sits in. A role the school made goes under "Made by your school". */
export function roleArea(role: Pick<RoleSummary, 'key' | 'isSystem'>): RoleArea | 'custom' {
  return (role.isSystem ? INFO[role.key]?.area : undefined) ?? 'custom';
}

/** The role's one line in the reader's language, when it is a ready-made role. */
export function roleLine(
  role: Pick<RoleSummary, 'key' | 'isSystem'>,
  locale: string,
): string | null {
  const info = role.isSystem ? INFO[role.key] : undefined;
  if (!info) return null;
  return locale === 'ar' ? info.ar : info.en;
}

/** The role's name in the reader's language. */
export function roleName(
  role: Pick<RoleSummary, 'key' | 'nameEn' | 'nameAr'>,
  locale: string,
): string {
  return (locale === 'ar' ? role.nameAr || role.nameEn : role.nameEn) || role.key;
}

/**
 * Subscription catalog — the single source of truth for plan tiers, the paid
 * capability keys, the metered limit dimensions, and the immutable set of CORE
 * School OS modules that are available on EVERY plan and must never be gated.
 *
 * Framework-free (no Prisma / Nest imports) so it can be shared by the API
 * (service + seed), the Admin UI, and tooling.
 */

/** Commercial tiers. Mirrors the Prisma `PlanTier` enum. */
export const PlanTier = {
  STARTER: 'STARTER',
  PROFESSIONAL: 'PROFESSIONAL',
  ENTERPRISE: 'ENTERPRISE',
} as const;
export type PlanTier = (typeof PlanTier)[keyof typeof PlanTier];

/**
 * CORE School OS modules. These are ALWAYS available regardless of plan and must
 * never be disabled by subscription logic. Feature checks for these keys always
 * resolve to `true`.
 */
export const CORE_MODULES = [
  'admissions',
  'students',
  'attendance',
  'finance',
  'academics',
  'parent_portal',
  'student_app',
  'timetable',
  'communication',
  'reporting',
] as const;
export type CoreModule = (typeof CORE_MODULES)[number];

const CORE_MODULE_SET = new Set<string>(CORE_MODULES);

/** Whether a feature key is a core module (always on, never gated). */
export function isCoreModule(key: string): boolean {
  return CORE_MODULE_SET.has(key);
}

/**
 * Subscription lifecycle states (mirrors the Prisma `SubscriptionStatus` enum). v2 adds READ_ONLY
 * (login + read, no writes) and ARCHIVED (terminal, not loginable as a customer).
 */
export const SubscriptionState = {
  TRIALING: 'TRIALING',
  ACTIVE: 'ACTIVE',
  PAST_DUE: 'PAST_DUE',
  GRACE_PERIOD: 'GRACE_PERIOD',
  READ_ONLY: 'READ_ONLY',
  SUSPENDED: 'SUSPENDED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type SubscriptionState = (typeof SubscriptionState)[keyof typeof SubscriptionState];

/** States in which the school retains full read+write access to its data. */
const WRITABLE = new Set<string>([
  SubscriptionState.TRIALING,
  SubscriptionState.ACTIVE,
  SubscriptionState.PAST_DUE,
  SubscriptionState.GRACE_PERIOD,
]);

/**
 * Whether a school in this state can sign in at all.
 *
 * Every state but ARCHIVED. Signing in is how a school reaches its own records, and the Munaxa
 * licensing contract keeps those reachable in every state short of deletion: a suspended or expired
 * school reads them, a cancelled one exports them. What a signed-in user may then *do* is decided
 * per request by {@link canMutate} and the read-only guard — never by refusing the door. ARCHIVED
 * is School's own terminal state, after the retention period, and is not loginable as a customer.
 */
export function canLogin(status: string): boolean {
  return status !== SubscriptionState.ARCHIVED;
}

/**
 * Whether create/update/delete is allowed in this state. READ_ONLY (and any suspended/terminal
 * state) blocks writes while still allowing reads and upgrade prompts. Absence of a subscription
 * (undefined/null) is permissive — pre-billing schools keep working.
 */
export function canMutate(status: string | null | undefined): boolean {
  if (status === null || status === undefined) return true;
  return WRITABLE.has(status);
}

/**
 * Paid capability keys (booleans) that a plan or a per-tenant override can grant.
 * Distinct from CORE_MODULES, which are never gated.
 */
export const PlanFeature = {
  API: 'api',
  AI_ASSISTANT: 'ai_assistant',
  SSO: 'sso',
  JOFOTARA: 'jofotara',
  ADVANCED_REPORTS: 'advanced_reports',
  AUTOMATION: 'automation',
  WHITE_LABEL: 'white_label',
  CUSTOM_INTEGRATIONS: 'custom_integrations',
  DEDICATED_SUPPORT: 'dedicated_support',
  ENTERPRISE_SECURITY: 'enterprise_security',
  ENTERPRISE_AI: 'enterprise_ai',
  BRANDING: 'branding',
  /**
   * Live bus tracking: the office's bus, route and stop pages under `/bus`, the Munaxa Driver app,
   * the office's live map and the parents' and students' Bus tab. Fares, admissions transport
   * choices, Areas and NFC transport events (`/transport/events`) are not part of it. It is also an optional module the school switches on
   * itself; the plan decides whether the school may switch it on at all.
   */
  BUS_TRACKING: 'bus_tracking',
  /**
   * The extra HR pages most schools do not need: recruitment (job postings, applicants,
   * interviews), performance reviews and staff training. Each is also an optional module the
   * school switches on itself (off by default); the plan decides whether it may. Staff records,
   * leave, staff attendance, assets and the payroll sheet are core and never gated.
   */
  RECRUITMENT: 'recruitment',
  PERFORMANCE: 'performance',
  TRAINING: 'training',
} as const;
export type PlanFeature = (typeof PlanFeature)[keyof typeof PlanFeature];

export const ALL_PLAN_FEATURES: PlanFeature[] = Object.values(PlanFeature);

/** Human labels for the capability keys (shown in the console + upgrade UI). */
export const PLAN_FEATURE_LABELS: Record<PlanFeature, string> = {
  [PlanFeature.API]: 'API access',
  [PlanFeature.AI_ASSISTANT]: 'AI Assistant',
  [PlanFeature.SSO]: 'Single Sign-On (SSO)',
  [PlanFeature.JOFOTARA]: 'JoFotara e-invoicing',
  [PlanFeature.ADVANCED_REPORTS]: 'Advanced reports',
  [PlanFeature.AUTOMATION]: 'Automation',
  [PlanFeature.WHITE_LABEL]: 'White-label branding',
  [PlanFeature.CUSTOM_INTEGRATIONS]: 'Custom integrations',
  [PlanFeature.DEDICATED_SUPPORT]: 'Dedicated support',
  [PlanFeature.ENTERPRISE_SECURITY]: 'Enterprise security',
  [PlanFeature.ENTERPRISE_AI]: 'Enterprise AI',
  [PlanFeature.BRANDING]: 'Custom branding',
  [PlanFeature.BUS_TRACKING]: 'Bus tracking and driver app',
  [PlanFeature.RECRUITMENT]: 'Recruitment',
  [PlanFeature.PERFORMANCE]: 'Performance reviews',
  [PlanFeature.TRAINING]: 'Staff training',
};

/**
 * Optional modules (per-school switches, see the API's `FeatureFlagKey`) that a plan must also
 * include. A module listed here works only when the school has switched it on AND its plan
 * includes the paired capability; the API checks both, and a school cannot switch it on while
 * its plan leaves it out.
 */
export const MODULE_PLAN_FEATURE: Readonly<Record<string, PlanFeature>> = {
  bus_tracking: PlanFeature.BUS_TRACKING,
  recruitment: PlanFeature.RECRUITMENT,
  performance: PlanFeature.PERFORMANCE,
  training: PlanFeature.TRAINING,
};

/** The plan capability a module also needs, or `undefined` when the plan does not decide it. */
export function modulePlanFeature(moduleKey: string): PlanFeature | undefined {
  return Object.prototype.hasOwnProperty.call(MODULE_PLAN_FEATURE, moduleKey)
    ? MODULE_PLAN_FEATURE[moduleKey]
    : undefined;
}

/** Metered limit dimensions. Mirrors {@link SubscriptionPlan} numeric columns + usage metrics. */
export const LimitKey = {
  STUDENTS: 'students',
  CAMPUSES: 'campuses',
  STAFF: 'staff',
  STORAGE_GB: 'storage_gb',
} as const;
export type LimitKey = (typeof LimitKey)[keyof typeof LimitKey];

/** `null` limit = UNLIMITED for that dimension. */
export type PlanLimits = {
  maxStudents: number | null;
  maxCampuses: number | null;
  maxStaff: number | null;
  storageGb: number | null;
};

export interface PlanDefinition {
  tier: PlanTier;
  name: string;
  description: string;
  sortOrder: number;
  limits: PlanLimits;
  /** Capability keys enabled on this plan. */
  features: PlanFeature[];
}

/**
 * Default plan catalog seeded during platform setup. Limits and capabilities follow
 * the product spec. `null` limit = unlimited. Prices live in Munaxa Control, not here.
 */
export const PLAN_CATALOG: Record<PlanTier, PlanDefinition> = {
  [PlanTier.STARTER]: {
    tier: PlanTier.STARTER,
    name: 'Starter',
    description: '1 campus, up to 300 students and 20 staff. Core School OS with standard reports.',
    sortOrder: 1,
    limits: { maxStudents: 300, maxCampuses: 1, maxStaff: 20, storageGb: 10 },
    features: [],
  },
  [PlanTier.PROFESSIONAL]: {
    tier: PlanTier.PROFESSIONAL,
    name: 'Professional',
    description:
      'Up to 5 campuses and 1,500 students, unlimited staff. Advanced reports, API, AI Assistant, SSO, JoFotara, bus tracking, recruitment, performance reviews and staff training.',
    sortOrder: 2,
    limits: { maxStudents: 1500, maxCampuses: 5, maxStaff: null, storageGb: 100 },
    features: [
      PlanFeature.ADVANCED_REPORTS,
      PlanFeature.API,
      PlanFeature.AI_ASSISTANT,
      PlanFeature.SSO,
      PlanFeature.JOFOTARA,
      PlanFeature.AUTOMATION,
      PlanFeature.BRANDING,
      PlanFeature.BUS_TRACKING,
      PlanFeature.RECRUITMENT,
      PlanFeature.PERFORMANCE,
      PlanFeature.TRAINING,
    ],
  },
  [PlanTier.ENTERPRISE]: {
    tier: PlanTier.ENTERPRISE,
    name: 'Enterprise',
    description:
      'Unlimited campuses, students and staff. White-label, custom integrations, dedicated support, enterprise security and AI.',
    sortOrder: 3,
    limits: { maxStudents: null, maxCampuses: null, maxStaff: null, storageGb: null },
    features: [
      PlanFeature.ADVANCED_REPORTS,
      PlanFeature.API,
      PlanFeature.AI_ASSISTANT,
      PlanFeature.SSO,
      PlanFeature.JOFOTARA,
      PlanFeature.AUTOMATION,
      PlanFeature.BRANDING,
      PlanFeature.BUS_TRACKING,
      PlanFeature.RECRUITMENT,
      PlanFeature.PERFORMANCE,
      PlanFeature.TRAINING,
      PlanFeature.WHITE_LABEL,
      PlanFeature.CUSTOM_INTEGRATIONS,
      PlanFeature.DEDICATED_SUPPORT,
      PlanFeature.ENTERPRISE_SECURITY,
      PlanFeature.ENTERPRISE_AI,
    ],
  },
};

export const PLAN_CATALOG_LIST: PlanDefinition[] = Object.values(PLAN_CATALOG).sort(
  (a, b) => a.sortOrder - b.sortOrder,
);

import { ForbiddenException, Injectable } from '@nestjs/common';
import type { FeatureFlag, Prisma } from '@prisma/client';
import { MODULE_PLAN_FEATURE, modulePlanFeature } from '@school/domain';
import { FeatureGate } from '../../feature-flags/feature-gate.service';
import { TenantContextStore } from '../../prisma/tenant-context';
import { SubscriptionService } from '../../subscription/subscription.service';
import { FeatureFlagRepository } from './feature-flag.repository';
import type { SetFeatureFlagDto } from './feature-flag.dto';

/**
 * A module switch as the school sees it. `includedInPlan` is `false` only for a module whose
 * plan capability (see `MODULE_PLAN_FEATURE`) the school's plan leaves out: the module then does
 * not work even when it is switched on, and it cannot be switched on.
 */
export type FeatureFlagView = Pick<FeatureFlag, 'key' | 'enabled'> &
  Partial<FeatureFlag> & { includedInPlan: boolean };

@Injectable()
export class FeatureFlagService {
  constructor(
    private readonly repo: FeatureFlagRepository,
    private readonly gate: FeatureGate,
    private readonly subscriptions: SubscriptionService,
  ) {}

  /**
   * Every switch the school has, plus every plan-paired module it has never switched (shown as
   * off), each with whether the plan includes it.
   */
  async list(): Promise<FeatureFlagView[]> {
    const flags = await this.repo.findAll();
    const views: FeatureFlagView[] = [];
    for (const flag of flags) {
      views.push({ ...flag, includedInPlan: await this.includedInPlan(flag.key) });
    }
    for (const key of Object.keys(MODULE_PLAN_FEATURE)) {
      if (flags.some((f) => f.key === key)) continue;
      views.push({ key, enabled: false, includedInPlan: await this.includedInPlan(key) });
    }
    return views.sort((a, b) => a.key.localeCompare(b.key));
  }

  /** Keys of the modules that work: switched on and allowed by the plan. */
  async modulesOn(): Promise<string[]> {
    const flags = await this.repo.findAll();
    const on: string[] = [];
    for (const flag of flags) {
      if (flag.enabled && (await this.includedInPlan(flag.key))) on.push(flag.key);
    }
    return on.sort();
  }

  async set(key: string, dto: SetFeatureFlagDto): Promise<FeatureFlag> {
    // Switching a module off is always allowed; switching on needs the plan to include it.
    if (dto.enabled) await this.assertIncludedInPlan(key);
    const flag = await this.repo.upsert(
      key,
      dto.enabled,
      dto.config as Prisma.InputJsonValue | undefined,
    );
    // Drop the gate cache so a toggle takes effect immediately (not after the TTL).
    const tenantId = TenantContextStore.getTenantId();
    if (tenantId) this.gate.invalidate(tenantId, key);
    return flag;
  }

  async isEnabled(key: string): Promise<boolean> {
    const flag = await this.repo.findByKey(key);
    return flag?.enabled ?? false;
  }

  /** Whether the plan allows this module. A module with no plan capability is always allowed. */
  private async includedInPlan(key: string): Promise<boolean> {
    const feature = modulePlanFeature(key);
    if (!feature) return true;
    const tenantId = TenantContextStore.getTenantId();
    if (!tenantId) return false; // fail closed: no school, no plan
    return this.subscriptions.canUseFeature(tenantId, feature);
  }

  private async assertIncludedInPlan(key: string): Promise<void> {
    const feature = modulePlanFeature(key);
    if (!feature) return;
    const tenantId = TenantContextStore.getTenantId();
    if (!tenantId) throw new ForbiddenException('Not available for this school.');
    await this.subscriptions.assertFeature(tenantId, feature);
  }
}

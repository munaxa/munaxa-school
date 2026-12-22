import { Global, Module } from '@nestjs/common';
import { SubscriptionService } from './subscription.service';
import { SubscriptionRepository } from './subscription.repository';
import { PlanFeatureGuard } from './plan-feature.guard';
import { ReadOnlyStateGuard } from './read-only-state.guard';
import { UsageService } from './usage.service';
import { LicenceSource } from './licence.source';
import { LicensingStateStore, PrismaLicensingStateStore } from './licensing-state.store';

/**
 * Subscription plane. Exported globally so any module can enforce limits/capabilities through
 * the central {@link SubscriptionService} (and use {@link PlanFeatureGuard} / `@RequirePlanFeature`)
 * without re-importing. {@link ReadOnlyStateGuard} blocks writes when a subscription is READ_ONLY.
 *
 * There is no school-facing subscription page or endpoint: plans, prices and limits are set in
 * Munaxa Control, which this module only enforces.
 */
@Global()
@Module({
  providers: [
    SubscriptionService,
    SubscriptionRepository,
    LicenceSource,
    { provide: LicensingStateStore, useClass: PrismaLicensingStateStore },
    PlanFeatureGuard,
    ReadOnlyStateGuard,
    UsageService,
  ],
  exports: [SubscriptionService, PlanFeatureGuard, ReadOnlyStateGuard],
})
export class SubscriptionModule {}

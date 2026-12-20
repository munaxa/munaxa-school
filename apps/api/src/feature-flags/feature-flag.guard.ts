import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { modulePlanFeature } from '@school/domain';
import type { AuthenticatedUser } from '../auth/auth.types';
import { SubscriptionService } from '../subscription/subscription.service';
import { FEATURE_KEY } from './require-feature.decorator';
import { FeatureGate } from './feature-gate.service';

/**
 * Enforces a per-tenant feature flag declared via {@link RequireFeature}. Runs as a
 * controller-scoped guard (after the global auth guard, so `request.user` is set). If the
 * flag is not enabled for the tenant, the module is treated as if it does not exist (403).
 *
 * A module paired with a plan capability (`MODULE_PLAN_FEATURE`, e.g. `bus_tracking`) also needs
 * the school's plan to include it, so every route behind the module switch is plan-gated here,
 * centrally, even if a controller forgets its own `@RequirePlanFeature`.
 */
@Injectable()
export class FeatureFlagGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly gate: FeatureGate,
    private readonly subscriptions: SubscriptionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const key = this.reflector.getAllAndOverride<string>(FEATURE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!key) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) throw new ForbiddenException('Not authenticated');

    // The plan first: a module the plan leaves out is refused even when switched on. Platform
    // principals are not plan-gated (as in PlanFeatureGuard).
    const planFeature = modulePlanFeature(key);
    if (planFeature && !user.isPlatform) {
      await this.subscriptions.assertFeature(user.tenantId, planFeature);
    }

    const enabled = await this.gate.isEnabled(user.tenantId, key);
    if (!enabled) {
      throw new ForbiddenException(`Module '${key}' is not enabled for this tenant`);
    }
    return true;
  }
}

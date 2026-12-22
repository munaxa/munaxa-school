import { Injectable } from '@nestjs/common';
import { TenantConnectionManager } from '../prisma/tenant-connection.service';
import { withTenant } from '../prisma/tenant.helpers';
import type { SubscriptionSnapshot } from './subscription.types';

/**
 * Tenant-scoped reads/writes for the subscription plane. Everything runs under RLS
 * (`withTenant`) against the tenant's own database, so a school can only ever touch
 * its own subscription, usage and overrides.
 */
@Injectable()
export class SubscriptionRepository {
  constructor(private readonly connections: TenantConnectionManager) {}

  /** Load the full resolution snapshot for a tenant in a single transaction. */
  async loadSnapshot(tenantId: string): Promise<SubscriptionSnapshot> {
    return withTenant(this.connections.clientFor(tenantId), tenantId, async (tx) => {
      const now = new Date();
      const [subscription, overrideRows, usageRows] = await Promise.all([
        tx.tenantSubscription.findFirst({
          where: { tenantId },
          include: { plan: { include: { features: true } } },
        }),
        tx.tenantFeatureOverride.findMany({ where: { tenantId } }),
        tx.subscriptionUsage.findMany({ where: { tenantId } }),
      ]);

      const overrides = new Map(
        overrideRows
          .filter((o) => o.expiresAt === null || o.expiresAt > now)
          .map((o) => [o.key, o] as const),
      );
      const usage = new Map(usageRows.map((u) => [u.metric, u.value] as const));
      return { subscription, overrides, usage };
    });
  }

  /** Set (upsert) a usage counter for a metric. Used by the usage-sync path. */
  setUsage(tenantId: string, metric: string, value: number) {
    return withTenant(this.connections.clientFor(tenantId), tenantId, (tx) =>
      tx.subscriptionUsage.upsert({
        where: { tenantId_metric: { tenantId, metric } },
        create: { tenantId, metric, value },
        update: { value },
      }),
    );
  }

  /** Increment (upsert) a usage counter by a delta. Used for metered dimensions (API/AI traffic). */
  incrementUsage(tenantId: string, metric: string, delta: number) {
    return withTenant(this.connections.clientFor(tenantId), tenantId, (tx) =>
      tx.subscriptionUsage.upsert({
        where: { tenantId_metric: { tenantId, metric } },
        create: { tenantId, metric, value: Math.max(0, delta) },
        update: { value: { increment: delta } },
      }),
    );
  }
}

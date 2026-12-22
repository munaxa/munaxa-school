-- Owner decision, 22 Dec 2026: School's plans, prices and billing are managed only in Munaxa
-- Control. Drop the old Platform Console's billing, coupon, trial, upgrade-request, price-book,
-- plan-version, feature-catalogue and webhook tables, and the plan price columns. No code has read
-- or written them since the console was removed (munaxa-school#34, #74). Their RLS policies go
-- with the tables. This cannot be undone; School had no real customers when it was approved.

-- DropForeignKey
ALTER TABLE "TenantSubscription" DROP CONSTRAINT "TenantSubscription_couponId_fkey";

-- DropForeignKey
ALTER TABLE "TenantSubscription" DROP CONSTRAINT "TenantSubscription_planVersionId_fkey";

-- DropForeignKey
ALTER TABLE "PlanChangeHistory" DROP CONSTRAINT "PlanChangeHistory_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "PlanChangeHistory" DROP CONSTRAINT "PlanChangeHistory_fromPlanId_fkey";

-- DropForeignKey
ALTER TABLE "PlanChangeHistory" DROP CONSTRAINT "PlanChangeHistory_toPlanId_fkey";

-- DropForeignKey
ALTER TABLE "BillingProfile" DROP CONSTRAINT "BillingProfile_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "Trial" DROP CONSTRAINT "Trial_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "Trial" DROP CONSTRAINT "Trial_planId_fkey";

-- DropForeignKey
ALTER TABLE "UpgradeRequest" DROP CONSTRAINT "UpgradeRequest_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "UpgradeRequest" DROP CONSTRAINT "UpgradeRequest_fromPlanId_fkey";

-- DropForeignKey
ALTER TABLE "UpgradeRequest" DROP CONSTRAINT "UpgradeRequest_requestedPlanId_fkey";

-- DropForeignKey
ALTER TABLE "PriceBook" DROP CONSTRAINT "PriceBook_planId_fkey";

-- DropForeignKey
ALTER TABLE "PlanVersion" DROP CONSTRAINT "PlanVersion_planId_fkey";

-- DropForeignKey
ALTER TABLE "BillingInvoice" DROP CONSTRAINT "BillingInvoice_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "BillingInvoiceLine" DROP CONSTRAINT "BillingInvoiceLine_invoiceId_fkey";

-- DropForeignKey
ALTER TABLE "BillingPayment" DROP CONSTRAINT "BillingPayment_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "BillingPayment" DROP CONSTRAINT "BillingPayment_invoiceId_fkey";

-- DropForeignKey
ALTER TABLE "BillingRefund" DROP CONSTRAINT "BillingRefund_paymentId_fkey";

-- DropForeignKey
ALTER TABLE "BillingPaymentMethod" DROP CONSTRAINT "BillingPaymentMethod_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "BillingContact" DROP CONSTRAINT "BillingContact_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "WebhookEndpoint" DROP CONSTRAINT "WebhookEndpoint_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "WebhookDelivery" DROP CONSTRAINT "WebhookDelivery_endpointId_fkey";

-- DropIndex
DROP INDEX "TenantSubscription_couponId_idx";

-- DropIndex
DROP INDEX "TenantSubscription_planVersionId_idx";

-- AlterTable
ALTER TABLE "SubscriptionPlan" DROP COLUMN "currency",
DROP COLUMN "priceMonthly",
DROP COLUMN "priceYearly";

-- AlterTable
ALTER TABLE "TenantSubscription" DROP COLUMN "couponId",
DROP COLUMN "planVersionId";

-- DropTable
DROP TABLE "PlanChangeHistory";

-- DropTable
DROP TABLE "BillingProfile";

-- DropTable
DROP TABLE "Coupon";

-- DropTable
DROP TABLE "Trial";

-- DropTable
DROP TABLE "UpgradeRequest";

-- DropTable
DROP TABLE "PriceBook";

-- DropTable
DROP TABLE "PlanVersion";

-- DropTable
DROP TABLE "FeatureCatalog";

-- DropTable (child first: its RLS policy reads the parent table)
DROP TABLE "BillingInvoiceLine";

-- DropTable
DROP TABLE "BillingInvoice";

-- DropTable
DROP TABLE "BillingPayment";

-- DropTable
DROP TABLE "BillingRefund";

-- DropTable
DROP TABLE "BillingPaymentMethod";

-- DropTable
DROP TABLE "BillingContact";

-- DropTable
DROP TABLE "BillingTaxRate";

-- DropTable (child first: its RLS policy reads the parent table)
DROP TABLE "WebhookDelivery";

-- DropTable
DROP TABLE "WebhookEndpoint";

-- DropEnum
DROP TYPE "UpgradeRequestStatus";

-- DropEnum
DROP TYPE "CouponType";

-- DropEnum
DROP TYPE "CouponDuration";

-- DropEnum
DROP TYPE "PaymentProvider";

-- DropEnum
DROP TYPE "BillingInvoiceStatus";

-- DropEnum
DROP TYPE "BillingPaymentStatus";

-- DropEnum
DROP TYPE "WebhookDeliveryStatus";


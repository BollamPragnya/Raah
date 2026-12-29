-- Phase 5: white-label tiers (setup fee, feature set, grace period), plan changes and a subscription lifecycle history. Additive only.
ALTER TABLE "subscription_plans"
  ADD COLUMN "setupFeePaise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "tier" TEXT,
  ADD COLUMN "gracePeriodDays" INTEGER,
  ADD COLUMN "features" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "subscription_plans"
  ADD CONSTRAINT "plan_setup_fee" CHECK ("setupFeePaise" >= 0 AND "setupFeePaise" % 100 = 0),
  ADD CONSTRAINT "plan_tier" CHECK ("tier" IS NULL OR "tier" IN ('STARTER','PROFESSIONAL','ENTERPRISE','CUSTOM')),
  ADD CONSTRAINT "plan_grace" CHECK ("gracePeriodDays" IS NULL OR ("gracePeriodDays" >= 0 AND "gracePeriodDays" <= 90));

-- What the business agreed to at subscribe time (later plan edits never change it), and a plan change waiting to take effect.
ALTER TABLE "tenant_subscriptions"
  ADD COLUMN "setupFeePaise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "gracePeriodDays" INTEGER,
  ADD COLUMN "suspendedAt" TIMESTAMP(3),
  ADD COLUMN "pendingPlanId" UUID,
  ADD COLUMN "pendingInterval" TEXT,
  ADD COLUMN "pendingMode" TEXT,
  ADD COLUMN "pendingInvoiceId" UUID;
ALTER TABLE "tenant_subscriptions" ADD CONSTRAINT "subscription_pending_mode" CHECK ("pendingMode" IS NULL OR "pendingMode" IN ('ON_PAYMENT','AT_RENEWAL'));

-- One invoice per (subscription, kind, period): a setup fee and the first period share a start date.
DROP INDEX "tenant_invoices_subscriptionId_periodStart_key";
CREATE UNIQUE INDEX "tenant_invoices_subscriptionId_kind_periodStart_key" ON "tenant_invoices"("subscriptionId", "kind", "periodStart");

CREATE TABLE "subscription_events" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "subscriptionId" UUID,
    "kind" TEXT NOT NULL,
    "fromPlan" TEXT,
    "toPlan" TEXT,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "subscription_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "subscription_events_tenantId_createdAt_idx" ON "subscription_events"("tenantId", "createdAt");
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TRIGGER "subscription_events_no_change" BEFORE UPDATE OR DELETE ON "subscription_events" FOR EACH ROW EXECUTE FUNCTION "financial_record_immutable"();
CREATE POLICY tenant_isolation ON subscription_events USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant());
INSERT INTO "rls_tables" VALUES ('subscription_events');

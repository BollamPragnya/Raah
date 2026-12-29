-- B2B finance: plans, subscriptions, commercial terms, wallet + immutable ledger, commissions, invoices, payouts. Additive only.

CREATE TABLE "subscription_plans" (
    "id" UUID NOT NULL, "code" TEXT NOT NULL, "name" TEXT NOT NULL, "description" TEXT,
    "monthlyPaise" INTEGER NOT NULL, "quarterlyPaise" INTEGER NOT NULL, "annualPaise" INTEGER NOT NULL,
    "entitlements" JSONB NOT NULL DEFAULT '{}', "active" BOOLEAN NOT NULL DEFAULT true, "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "subscription_plans_code_key" ON "subscription_plans"("code");

CREATE TABLE "tenant_subscriptions" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "planId" UUID NOT NULL, "interval" TEXT NOT NULL, "status" TEXT NOT NULL,
    "pricePaise" INTEGER NOT NULL, "waived" BOOLEAN NOT NULL DEFAULT false, "trialEndsAt" TIMESTAMP(3),
    "currentPeriodStart" TIMESTAMP(3) NOT NULL, "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false, "pastDueSince" TIMESTAMP(3), "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_subscriptions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tenant_subscriptions_tenantId_key" ON "tenant_subscriptions"("tenantId");
CREATE INDEX "tenant_subscriptions_status_currentPeriodEnd_idx" ON "tenant_subscriptions"("status", "currentPeriodEnd");
ALTER TABLE "tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "tenant_commercial_terms" (
    "tenantId" UUID NOT NULL, "commissionBps" INTEGER NOT NULL DEFAULT 0, "serviceCommissionBps" JSONB NOT NULL DEFAULT '{}',
    "markupShareBps" INTEGER NOT NULL DEFAULT 0, "maxMarkupBps" INTEGER NOT NULL DEFAULT 2000, "payoutDelayDays" INTEGER NOT NULL DEFAULT 0,
    "updatedBy" UUID, "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_commercial_terms_pkey" PRIMARY KEY ("tenantId"),
    CONSTRAINT "terms_bps_range" CHECK ("commissionBps" BETWEEN 0 AND 10000 AND "markupShareBps" BETWEEN 0 AND 10000 AND "maxMarkupBps" BETWEEN 0 AND 100000)
);
ALTER TABLE "tenant_commercial_terms" ADD CONSTRAINT "tenant_commercial_terms_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "tenant_markup_rules" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "service" TEXT NOT NULL, "kind" TEXT NOT NULL,
    "valueBps" INTEGER, "flatPaise" INTEGER, "active" BOOLEAN NOT NULL DEFAULT true, "createdBy" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_markup_rules_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tenant_markup_rules_tenantId_service_key" ON "tenant_markup_rules"("tenantId", "service");

CREATE TABLE "tenant_wallets" (
    "tenantId" UUID NOT NULL, "balancePaise" BIGINT NOT NULL DEFAULT 0, "creditLimitPaise" BIGINT NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_wallets_pkey" PRIMARY KEY ("tenantId"),
    -- Voluntary debits (payouts, subscription) are held to balance >= -credit by the ledger service. Clawbacks and staff
    -- adjustments may legitimately push the balance lower (money already paid out and then refunded), so no CHECK on it.
    CONSTRAINT "wallet_credit_nonneg" CHECK ("creditLimitPaise" >= 0)
);
ALTER TABLE "tenant_wallets" ADD CONSTRAINT "tenant_wallets_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "tenant_ledger_entries" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "type" TEXT NOT NULL, "amountPaise" BIGINT NOT NULL, "balanceAfter" BIGINT NOT NULL,
    "reference" TEXT NOT NULL, "bookingId" UUID, "invoiceId" UUID, "note" TEXT, "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_ledger_entries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tenant_ledger_entries_reference_key" ON "tenant_ledger_entries"("reference");
CREATE INDEX "tenant_ledger_entries_tenantId_createdAt_idx" ON "tenant_ledger_entries"("tenantId", "createdAt");
CREATE INDEX "tenant_ledger_entries_bookingId_idx" ON "tenant_ledger_entries"("bookingId");
-- Financial history is append-only: no code path, including a future bug, can rewrite or delete it.
CREATE FUNCTION "tenant_ledger_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'tenant_ledger_entries is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "tenant_ledger_no_update" BEFORE UPDATE OR DELETE ON "tenant_ledger_entries" FOR EACH ROW EXECUTE FUNCTION "tenant_ledger_immutable"();
CREATE TRIGGER "tenant_ledger_no_truncate" BEFORE TRUNCATE ON "tenant_ledger_entries" FOR EACH STATEMENT EXECUTE FUNCTION "tenant_ledger_immutable"();

CREATE TABLE "booking_commissions" (
    "id" UUID NOT NULL, "bookingId" UUID NOT NULL, "tenantId" UUID NOT NULL, "service" TEXT NOT NULL,
    "basePaise" INTEGER NOT NULL, "sellingPaise" INTEGER NOT NULL, "markupPaise" INTEGER NOT NULL,
    "commissionBps" INTEGER NOT NULL, "markupShareBps" INTEGER NOT NULL,
    "commissionPaise" INTEGER NOT NULL, "markupSharePaise" INTEGER NOT NULL, "earningPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING', "earnedAt" TIMESTAMP(3), "reversedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "booking_commissions_pkey" PRIMARY KEY ("id"),
    -- A tenant can never sell below the platform price.
    CONSTRAINT "commission_no_undercut" CHECK ("sellingPaise" >= "basePaise" AND "markupPaise" = "sellingPaise" - "basePaise")
);
CREATE UNIQUE INDEX "booking_commissions_bookingId_key" ON "booking_commissions"("bookingId");
CREATE INDEX "booking_commissions_tenantId_status_idx" ON "booking_commissions"("tenantId", "status");

CREATE TABLE "tenant_invoices" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "number" TEXT NOT NULL, "kind" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "subscriptionId" UUID, "periodStart" TIMESTAMP(3) NOT NULL, "periodEnd" TIMESTAMP(3) NOT NULL,
    "subtotalPaise" INTEGER NOT NULL, "taxRateBps" INTEGER NOT NULL, "taxPaise" INTEGER NOT NULL, "totalPaise" INTEGER NOT NULL,
    "items" JSONB NOT NULL, "paymentMethod" TEXT, "paymentRef" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "paidAt" TIMESTAMP(3),
    CONSTRAINT "tenant_invoices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tenant_invoices_number_key" ON "tenant_invoices"("number");
CREATE UNIQUE INDEX "tenant_invoices_subscriptionId_periodStart_key" ON "tenant_invoices"("subscriptionId", "periodStart");
CREATE INDEX "tenant_invoices_tenantId_issuedAt_idx" ON "tenant_invoices"("tenantId", "issuedAt");

CREATE TABLE "tenant_invoice_counters" ("year" INTEGER NOT NULL, "last" INTEGER NOT NULL DEFAULT 0, CONSTRAINT "tenant_invoice_counters_pkey" PRIMARY KEY ("year"));

CREATE TABLE "tenant_payouts" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "amountPaise" BIGINT NOT NULL, "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "requestedBy" UUID NOT NULL, "bankRef" TEXT, "note" TEXT, "decidedBy" UUID, "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_payouts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payout_positive" CHECK ("amountPaise" > 0)
);
CREATE INDEX "tenant_payouts_tenantId_createdAt_idx" ON "tenant_payouts"("tenantId", "createdAt");
CREATE INDEX "tenant_payouts_status_createdAt_idx" ON "tenant_payouts"("status", "createdAt");

-- Phase 8: payout bank details, payout policies, the approval/processing steps and which earnings a payout covers. Additive only.

-- Where a business is paid. A change is a new row (the old one is kept, deactivated); the number is encrypted at rest.
CREATE TABLE "tenant_bank_accounts" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "holderName" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "ifsc" TEXT NOT NULL,
    "accountNumberEnc" TEXT NOT NULL,
    "last4" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "verifiedAt" TIMESTAMP(3),
    "verifiedBy" UUID,
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),
    CONSTRAINT "tenant_bank_accounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bank_account_status" CHECK ("status" IN ('ACTIVE','RETIRED')),
    CONSTRAINT "bank_account_ifsc" CHECK ("ifsc" ~ '^[A-Z]{4}0[A-Z0-9]{6}$')
);
CREATE UNIQUE INDEX "tenant_bank_accounts_one_active" ON "tenant_bank_accounts"("tenantId") WHERE "status" = 'ACTIVE';
CREATE INDEX "tenant_bank_accounts_tenantId_idx" ON "tenant_bank_accounts"("tenantId");
ALTER TABLE "tenant_bank_accounts" ADD CONSTRAINT "tenant_bank_accounts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Payout rules: the platform default (tenantId null) and per-business overrides.
CREATE TABLE "payout_policies" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "minPaise" INTEGER NOT NULL DEFAULT 0,
    "maxPaise" INTEGER,
    "maxOpenRequests" INTEGER NOT NULL DEFAULT 3,
    "requireVerifiedBank" BOOLEAN NOT NULL DEFAULT true,
    "dualControl" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "payout_policies_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payout_policy_range" CHECK ("minPaise" >= 0 AND "minPaise" % 100 = 0 AND ("maxPaise" IS NULL OR ("maxPaise" >= "minPaise" AND "maxPaise" % 100 = 0)) AND "maxOpenRequests" BETWEEN 1 AND 20)
);
CREATE UNIQUE INDEX "payout_policies_tenantId_key" ON "payout_policies"("tenantId") WHERE "tenantId" IS NOT NULL;
CREATE UNIQUE INDEX "payout_policies_default_key" ON "payout_policies"((1)) WHERE "tenantId" IS NULL;
ALTER TABLE "payout_policies" ADD CONSTRAINT "payout_policies_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- REQUESTED -> APPROVED -> PROCESSING -> PAID, or REJECTED / FAILED (the money returns to the wallet).
ALTER TABLE "tenant_payouts"
  ADD COLUMN "bankSnapshot" JSONB,
  ADD COLUMN "approvedBy" UUID,
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "processingBy" UUID,
  ADD COLUMN "processingAt" TIMESTAMP(3),
  ADD COLUMN "failureReason" TEXT;
ALTER TABLE "tenant_payouts" ADD CONSTRAINT "payout_status" CHECK ("status" IN ('REQUESTED','APPROVED','PROCESSING','PAID','REJECTED','FAILED'));

-- Which earnings a payout covers (oldest available first), so each commission can show PAYOUT_REQUESTED / PAYOUT_COMPLETED.
CREATE TABLE "commission_payout_allocations" (
    "id" UUID NOT NULL,
    "payoutId" UUID NOT NULL,
    "commissionId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'HELD',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),
    CONSTRAINT "commission_payout_allocations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "allocation_amount" CHECK ("amountPaise" > 0),
    CONSTRAINT "allocation_status" CHECK ("status" IN ('HELD','PAID','RELEASED'))
);
CREATE INDEX "commission_payout_allocations_payoutId_idx" ON "commission_payout_allocations"("payoutId");
CREATE INDEX "commission_payout_allocations_commissionId_status_idx" ON "commission_payout_allocations"("commissionId", "status");

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tenant_bank_accounts','commission_payout_allocations'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;
INSERT INTO "rls_tables" VALUES ('tenant_bank_accounts'), ('commission_payout_allocations');

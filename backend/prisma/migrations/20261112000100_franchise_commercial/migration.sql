-- Phase 4: franchise commercial management (joining fee, security deposit, territories, status stages)
-- and the commercial_payments table that every fee (franchise, white-label, subscription) is recorded in. Additive only.

-- Money received or refunded for commercial fees. Independent of the accounting ledger (tenant_ledger_entries).
CREATE TABLE "commercial_payments" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'IN',
    "method" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "amountPaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "reference" TEXT,
    "idempotencyKey" TEXT,
    "gateway" TEXT,
    "gatewayOrderId" TEXT,
    "gatewayPaymentId" TEXT,
    "gatewayRefundId" TEXT,
    "failureReason" TEXT,
    "targetType" TEXT,
    "targetId" UUID,
    "invoiceId" UUID,
    "refundOfId" UUID,
    "note" TEXT,
    "recordedBy" UUID,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "commercial_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "commercial_payments_amount" CHECK ("amountPaise" > 0),
    CONSTRAINT "commercial_payments_type" CHECK ("type" IN ('WHITE_LABEL_SETUP_FEE','WHITE_LABEL_SUBSCRIPTION','FRANCHISE_JOINING_FEE','FRANCHISE_SECURITY_DEPOSIT','SUBSCRIPTION_RENEWAL','ADDITIONAL_SERVICE_FEE')),
    CONSTRAINT "commercial_payments_direction" CHECK ("direction" IN ('IN','OUT')),
    CONSTRAINT "commercial_payments_method" CHECK ("method" IN ('GATEWAY','BANK_TRANSFER','MANUAL')),
    CONSTRAINT "commercial_payments_status" CHECK ("status" IN ('CREATED','PENDING','SUCCEEDED','FAILED','REFUNDED','CANCELLED'))
);
CREATE UNIQUE INDEX "commercial_payments_idempotencyKey_key" ON "commercial_payments"("idempotencyKey");
CREATE UNIQUE INDEX "commercial_payments_gateway_order_key" ON "commercial_payments"("gateway", "gatewayOrderId") WHERE "gatewayOrderId" IS NOT NULL;
CREATE UNIQUE INDEX "commercial_payments_gateway_payment_key" ON "commercial_payments"("gateway", "gatewayPaymentId") WHERE "gatewayPaymentId" IS NOT NULL;
CREATE UNIQUE INDEX "commercial_payments_gateway_refund_key" ON "commercial_payments"("gateway", "gatewayRefundId") WHERE "gatewayRefundId" IS NOT NULL;
CREATE INDEX "commercial_payments_tenantId_createdAt_idx" ON "commercial_payments"("tenantId", "createdAt");
CREATE INDEX "commercial_payments_type_status_idx" ON "commercial_payments"("type", "status");
CREATE INDEX "commercial_payments_targetType_targetId_idx" ON "commercial_payments"("targetType", "targetId");
ALTER TABLE "commercial_payments" ADD CONSTRAINT "commercial_payments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One row per franchise: its commercial terms and where it is on the way to ACTIVE.
CREATE TABLE "franchise_profiles" (
    "tenantId" UUID NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "joiningFeePaise" INTEGER NOT NULL DEFAULT 0,
    "feeDueDate" DATE,
    "installmentsAllowed" BOOLEAN NOT NULL DEFAULT false,
    "joiningFeeRefundable" BOOLEAN NOT NULL DEFAULT false,
    "depositPaise" INTEGER NOT NULL DEFAULT 0,
    "depositRefundable" BOOLEAN NOT NULL DEFAULT true,
    "requiredDocuments" JSONB NOT NULL DEFAULT '[]',
    "approvedBy" UUID,
    "approvedAt" TIMESTAMP(3),
    "stageReason" TEXT,
    "updatedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "franchise_profiles_pkey" PRIMARY KEY ("tenantId"),
    CONSTRAINT "franchise_stage" CHECK ("stage" IN ('PENDING_APPROVAL','APPROVED','PAYMENT_PENDING','ACTIVE','SUSPENDED','TERMINATED')),
    CONSTRAINT "franchise_amounts" CHECK ("joiningFeePaise" >= 0 AND "depositPaise" >= 0 AND "joiningFeePaise" % 100 = 0 AND "depositPaise" % 100 = 0)
);
ALTER TABLE "franchise_profiles" ADD CONSTRAINT "franchise_profiles_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The joining-fee payment schedule (one row for a single payment, several for instalments).
CREATE TABLE "franchise_fee_installments" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "paymentId" UUID,
    "waivedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "franchise_fee_installments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "installment_amount" CHECK ("amountPaise" > 0),
    CONSTRAINT "installment_status" CHECK ("status" IN ('PENDING','PAID','WAIVED','CANCELLED'))
);
CREATE UNIQUE INDEX "franchise_fee_installments_tenantId_seq_key" ON "franchise_fee_installments"("tenantId", "seq");
ALTER TABLE "franchise_fee_installments" ADD CONSTRAINT "franchise_fee_installments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Documents a franchise must supply; staff verify each one.
CREATE TABLE "franchise_documents" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "verifiedBy" UUID,
    "verifiedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "franchise_documents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "franchise_document_status" CHECK ("status" IN ('PENDING','RECEIVED','VERIFIED','REJECTED'))
);
CREATE UNIQUE INDEX "franchise_documents_tenantId_name_key" ON "franchise_documents"("tenantId", "name");
ALTER TABLE "franchise_documents" ADD CONSTRAINT "franchise_documents_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Security deposit history, separate from fees and bookings. Append-only: a correction is a new ADJUSTED row.
CREATE TABLE "franchise_deposit_transactions" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "balanceAfterPaise" INTEGER NOT NULL,
    "paymentId" UUID,
    "reference" TEXT NOT NULL,
    "note" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "franchise_deposit_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "deposit_kind" CHECK ("kind" IN ('COLLECTED','REFUNDED','ADJUSTED','FORFEITED')),
    CONSTRAINT "deposit_amount" CHECK ("amountPaise" <> 0),
    CONSTRAINT "deposit_balance" CHECK ("balanceAfterPaise" >= 0)
);
CREATE UNIQUE INDEX "franchise_deposit_transactions_reference_key" ON "franchise_deposit_transactions"("reference");
CREATE INDEX "franchise_deposit_transactions_tenantId_createdAt_idx" ON "franchise_deposit_transactions"("tenantId", "createdAt");
ALTER TABLE "franchise_deposit_transactions" ADD CONSTRAINT "franchise_deposit_transactions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE FUNCTION "financial_record_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "deposit_no_change" BEFORE UPDATE OR DELETE ON "franchise_deposit_transactions" FOR EACH ROW EXECUTE FUNCTION "financial_record_immutable"();
CREATE TRIGGER "deposit_no_truncate" BEFORE TRUNCATE ON "franchise_deposit_transactions" FOR EACH STATEMENT EXECUTE FUNCTION "financial_record_immutable"();

-- Territories are configured data (nothing hardcoded). A territory may sit inside a bigger one (a city inside a state).
CREATE TABLE "territories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL DEFAULT 'IN',
    "state" TEXT,
    "city" TEXT,
    "parentId" UUID,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "territories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "territory_level" CHECK ("level" IN ('COUNTRY','STATE','CITY','REGION'))
);
CREATE UNIQUE INDEX "territories_identity_key" ON "territories"("countryCode", "level", lower("name"), coalesce("state", ''));
ALTER TABLE "territories" ADD CONSTRAINT "territories_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "territories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "territory_assignments" (
    "id" UUID NOT NULL,
    "territoryId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "exclusive" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startsOn" DATE NOT NULL DEFAULT CURRENT_DATE,
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "territory_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "assignment_status" CHECK ("status" IN ('ACTIVE','ENDED'))
);
-- The database refuses a second live exclusive owner of one territory, and the same franchise twice.
CREATE UNIQUE INDEX "territory_one_exclusive_owner" ON "territory_assignments"("territoryId") WHERE "exclusive" AND "status" = 'ACTIVE';
CREATE UNIQUE INDEX "territory_one_live_assignment" ON "territory_assignments"("territoryId", "tenantId") WHERE "status" = 'ACTIVE';
CREATE INDEX "territory_assignments_tenantId_status_idx" ON "territory_assignments"("tenantId", "status");
ALTER TABLE "territory_assignments" ADD CONSTRAINT "territory_assignments_territoryId_fkey" FOREIGN KEY ("territoryId") REFERENCES "territories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "territory_assignments" ADD CONSTRAINT "territory_assignments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS policies for the new tenant-owned tables (inert until tenant_rls_enable()).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['commercial_payments','franchise_profiles','franchise_fee_installments','franchise_documents','franchise_deposit_transactions','territory_assignments'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

-- From here on the tables RLS covers are rows in a registry, so a new migration adds one INSERT instead of rewriting a function.
CREATE TABLE "rls_tables" ("name" TEXT PRIMARY KEY);
INSERT INTO "rls_tables" SELECT unnest(tenant_rls_tables());
INSERT INTO "rls_tables" VALUES ('commercial_payments'),('franchise_profiles'),('franchise_fee_installments'),('franchise_documents'),('franchise_deposit_transactions'),('territory_assignments');
CREATE OR REPLACE FUNCTION tenant_rls_tables() RETURNS text[] LANGUAGE sql STABLE AS $$ SELECT array_agg("name" ORDER BY "name") FROM "rls_tables" $$;

-- Franchises that already exist keep working: their stage mirrors their current status, with no fee or deposit due.
INSERT INTO "franchise_profiles" ("tenantId", "stage", "updatedAt")
SELECT "id", CASE "status" WHEN 'ACTIVE' THEN 'ACTIVE' WHEN 'SUSPENDED' THEN 'SUSPENDED' WHEN 'TERMINATED' THEN 'TERMINATED' ELSE 'PENDING_APPROVAL' END, CURRENT_TIMESTAMP
FROM "tenants" WHERE "type" = 'FRANCHISE'
ON CONFLICT DO NOTHING;

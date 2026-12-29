-- Third B2B model: lead-based commission partners. Additive only: existing rows and behaviour are unchanged.
ALTER TYPE "TenantType" ADD VALUE IF NOT EXISTS 'LEAD_BASED';

-- Markup rules can now be for partners (audience), for one business (tenantId) and bounded (minPaise / maxPaise).
-- Every existing rule keeps audience RETAIL, so retail pricing is exactly as before.
ALTER TABLE "markup_rules" ADD COLUMN "audience" TEXT NOT NULL DEFAULT 'RETAIL', ADD COLUMN "tenantId" UUID, ADD COLUMN "minPaise" INTEGER, ADD COLUMN "maxPaise" INTEGER;
CREATE INDEX "markup_rules_audience_tenantId_idx" ON "markup_rules"("audience", "tenantId");
ALTER TABLE "markup_rules" ADD CONSTRAINT "markup_bounds" CHECK (("minPaise" IS NULL OR "minPaise" >= 0) AND ("maxPaise" IS NULL OR "maxPaise" >= 0) AND ("minPaise" IS NULL OR "maxPaise" IS NULL OR "minPaise" <= "maxPaise"));
ALTER TABLE "markup_rules" ADD CONSTRAINT "markup_audience" CHECK ("audience" IN ('RETAIL', 'LEAD_PARTNER'));

ALTER TABLE "tenant_commercial_terms" ADD COLUMN "features" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "booking_commissions" ADD COLUMN "adjustmentPaise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "booking_commissions" ADD CONSTRAINT "commission_adjustment_nonpositive" CHECK ("adjustmentPaise" <= 0);

CREATE TABLE "partner_markup_limits" (
    "id" UUID NOT NULL, "tenantId" UUID, "scope" TEXT NOT NULL, "category" TEXT, "productId" UUID,
    "minPaise" INTEGER, "maxPaise" INTEGER, "minBps" INTEGER, "maxBps" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true, "createdBy" UUID, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "partner_markup_limits_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "limit_scope" CHECK ("scope" IN ('DEFAULT', 'CATEGORY', 'PRODUCT')),
    CONSTRAINT "limit_ranges" CHECK (("minPaise" IS NULL OR "maxPaise" IS NULL OR "minPaise" <= "maxPaise") AND ("minBps" IS NULL OR "maxBps" IS NULL OR "minBps" <= "maxBps") AND coalesce("minPaise", 0) >= 0 AND coalesce("minBps", 0) >= 0)
);
CREATE INDEX "partner_markup_limits_tenantId_scope_active_idx" ON "partner_markup_limits"("tenantId", "scope", "active");

CREATE TABLE "partner_quotations" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "branchId" UUID, "number" TEXT NOT NULL, "customerId" UUID, "leadId" UUID,
    "productType" TEXT NOT NULL, "productId" UUID NOT NULL, "title" TEXT NOT NULL,
    "adults" INTEGER NOT NULL, "children" INTEGER NOT NULL DEFAULT 0, "travelFrom" DATE NOT NULL, "travelTo" DATE,
    "international" BOOLEAN NOT NULL DEFAULT false,
    "supplierBasePaise" INTEGER NOT NULL, "anytymflyMarkupPaise" INTEGER NOT NULL, "partnerPricePaise" INTEGER NOT NULL,
    "partnerMarkupPaise" INTEGER NOT NULL, "discountPaise" INTEGER NOT NULL DEFAULT 0, "customerPricePaise" INTEGER NOT NULL,
    "taxPaise" INTEGER NOT NULL, "gstBps" INTEGER NOT NULL, "pricing" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT', "validUntil" TIMESTAMP(3), "sentAt" TIMESTAMP(3), "bookingId" UUID, "notes" TEXT,
    "createdBy" UUID NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "partner_quotations_pkey" PRIMARY KEY ("id"),
    -- The arithmetic of the price can never be inconsistent, whatever code wrote the row.
    CONSTRAINT "quotation_partner_price" CHECK ("partnerPricePaise" = "supplierBasePaise" + "anytymflyMarkupPaise"),
    CONSTRAINT "quotation_customer_price" CHECK ("customerPricePaise" = "partnerPricePaise" + "partnerMarkupPaise" - "discountPaise"),
    CONSTRAINT "quotation_no_undercut" CHECK ("discountPaise" >= 0 AND "discountPaise" <= "partnerMarkupPaise" AND "partnerMarkupPaise" >= 0 AND "anytymflyMarkupPaise" >= 0)
);
CREATE UNIQUE INDEX "partner_quotations_number_key" ON "partner_quotations"("number");
CREATE INDEX "partner_quotations_tenantId_status_createdAt_idx" ON "partner_quotations"("tenantId", "status", "createdAt");
CREATE INDEX "partner_quotations_tenantId_createdBy_idx" ON "partner_quotations"("tenantId", "createdBy");
CREATE INDEX "partner_quotations_tenantId_branchId_idx" ON "partner_quotations"("tenantId", "branchId");
ALTER TABLE "partner_quotations" ADD CONSTRAINT "partner_quotations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "booking_pricing_breakdowns" (
    "id" UUID NOT NULL, "bookingId" UUID NOT NULL, "tenantId" UUID NOT NULL, "quotationId" UUID, "model" TEXT NOT NULL,
    "supplierBasePaise" INTEGER NOT NULL, "anytymflyMarkupPaise" INTEGER NOT NULL, "partnerPricePaise" INTEGER NOT NULL,
    "partnerMarkupPaise" INTEGER NOT NULL, "discountPaise" INTEGER NOT NULL, "customerPricePaise" INTEGER NOT NULL,
    "taxPaise" INTEGER NOT NULL, "gstBps" INTEGER NOT NULL, "tcsPaise" INTEGER NOT NULL DEFAULT 0, "rules" JSONB NOT NULL,
    "createdBy" UUID, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "booking_pricing_breakdowns_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "breakdown_partner_price" CHECK ("partnerPricePaise" = "supplierBasePaise" + "anytymflyMarkupPaise"),
    CONSTRAINT "breakdown_customer_price" CHECK ("customerPricePaise" = "partnerPricePaise" + "partnerMarkupPaise" - "discountPaise")
);
CREATE UNIQUE INDEX "booking_pricing_breakdowns_bookingId_key" ON "booking_pricing_breakdowns"("bookingId");
CREATE INDEX "booking_pricing_breakdowns_tenantId_createdAt_idx" ON "booking_pricing_breakdowns"("tenantId", "createdAt");

CREATE TABLE "booking_pricing_adjustments" (
    "id" UUID NOT NULL, "bookingId" UUID NOT NULL, "tenantId" UUID NOT NULL, "kind" TEXT NOT NULL, "refundPaise" INTEGER NOT NULL,
    "retainedBps" INTEGER NOT NULL, "partnerDeltaPaise" INTEGER NOT NULL, "anytymflyDeltaPaise" INTEGER NOT NULL, "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "booking_pricing_adjustments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "booking_pricing_adjustments_bookingId_idx" ON "booking_pricing_adjustments"("bookingId");
CREATE INDEX "booking_pricing_adjustments_tenantId_createdAt_idx" ON "booking_pricing_adjustments"("tenantId", "createdAt");

-- Pricing history is a financial record: the snapshot is written once and adjustments only ever append.
CREATE FUNCTION "pricing_history_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "breakdown_no_change" BEFORE UPDATE OR DELETE ON "booking_pricing_breakdowns" FOR EACH ROW EXECUTE FUNCTION "pricing_history_immutable"();
CREATE TRIGGER "adjustments_no_change" BEFORE UPDATE OR DELETE ON "booking_pricing_adjustments" FOR EACH ROW EXECUTE FUNCTION "pricing_history_immutable"();

-- Row-level security policies for the new tenant-owned tables (inert until tenant_rls_enable() is called).
CREATE POLICY tenant_isolation ON partner_quotations USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant());
CREATE POLICY tenant_isolation ON booking_pricing_breakdowns USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant());
CREATE POLICY tenant_isolation ON booking_pricing_adjustments USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant());
CREATE OR REPLACE FUNCTION tenant_rls_tables() RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['branches', 'tenant_customers', 'tenant_leads', 'tenant_lead_activities', 'tenant_wallets', 'tenant_ledger_entries',
               'booking_commissions', 'tenant_invoices', 'tenant_payouts', 'tenant_markup_rules', 'tenant_subscriptions',
               'tenant_commercial_terms', 'bookings', 'partner_quotations', 'booking_pricing_breakdowns', 'booking_pricing_adjustments']
$$;

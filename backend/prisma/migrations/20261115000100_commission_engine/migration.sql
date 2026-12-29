-- Phase 7: configurable commission rules, the commission lifecycle and partial (traveller / item) cancellation adjustments.
-- Additive only: every existing commission keeps its numbers.

CREATE TABLE "commission_rules" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "service" TEXT,
    "kind" TEXT NOT NULL,
    "valueBps" INTEGER,
    "fixedPaise" INTEGER,
    "basis" TEXT NOT NULL DEFAULT 'PARTNER_PRICE',
    "settlementDelayDays" INTEGER,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "commission_rule_kind" CHECK (("kind" = 'PERCENT' AND "valueBps" BETWEEN 0 AND 10000 AND "fixedPaise" IS NULL) OR ("kind" = 'FIXED' AND "fixedPaise" >= 0 AND "fixedPaise" % 100 = 0 AND "valueBps" IS NULL)),
    CONSTRAINT "commission_rule_basis" CHECK ("basis" IN ('PARTNER_PRICE','CUSTOMER_PRICE','MARGIN')),
    CONSTRAINT "commission_rule_delay" CHECK ("settlementDelayDays" IS NULL OR ("settlementDelayDays" BETWEEN 0 AND 180)),
    CONSTRAINT "commission_rule_dates" CHECK ("effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom")
);
CREATE INDEX "commission_rules_tenantId_service_active_idx" ON "commission_rules"("tenantId", "service", "active");
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- What rule produced a booking's commission, frozen on it (later rule changes never touch an existing booking).
ALTER TABLE "booking_commissions"
  ADD COLUMN "ruleId" UUID,
  ADD COLUMN "ruleKind" TEXT NOT NULL DEFAULT 'PERCENT',
  ADD COLUMN "fixedPaise" INTEGER,
  ADD COLUMN "basis" TEXT NOT NULL DEFAULT 'PARTNER_PRICE',
  ADD COLUMN "eligiblePaise" INTEGER,
  ADD COLUMN "settlementDelayDays" INTEGER,
  ADD COLUMN "availableAt" TIMESTAMP(3),
  ADD COLUMN "lifecycle" TEXT NOT NULL DEFAULT 'BOOKING_CREATED';
ALTER TABLE "booking_commissions" ADD CONSTRAINT "commission_lifecycle" CHECK ("lifecycle" IN ('BOOKING_CREATED','PAYMENT_PENDING','PAYMENT_CONFIRMED','TRIP_COMPLETED','COMMISSION_PENDING','COMMISSION_AVAILABLE','PAYOUT_REQUESTED','PAYOUT_COMPLETED','CANCELLED','REVERSED'));
ALTER TABLE "booking_commissions" ADD CONSTRAINT "commission_basis" CHECK ("basis" IN ('PARTNER_PRICE','CUSTOMER_PRICE','MARGIN'));
CREATE INDEX "booking_commissions_lifecycle_availableAt_idx" ON "booking_commissions"("lifecycle", "availableAt");

-- Existing rows: derive the lifecycle from what they already are, and the release date from the old payout delay.
UPDATE "booking_commissions" c SET "eligiblePaise" = c."basePaise";
UPDATE "booking_commissions" c SET
  "lifecycle" = CASE c."status" WHEN 'REVERSED' THEN 'REVERSED' WHEN 'EARNED' THEN 'COMMISSION_AVAILABLE'
                 ELSE CASE WHEN COALESCE((SELECT b."paidPaise" FROM "bookings" b WHERE b."id" = c."bookingId"), 0) > 0 THEN 'PAYMENT_CONFIRMED' ELSE 'PAYMENT_PENDING' END END,
  "settlementDelayDays" = COALESCE((SELECT t."payoutDelayDays" FROM "tenant_commercial_terms" t WHERE t."tenantId" = c."tenantId"), 0),
  "availableAt" = CASE WHEN c."status" = 'EARNED' THEN c."earnedAt" + make_interval(days => COALESCE((SELECT t."payoutDelayDays" FROM "tenant_commercial_terms" t WHERE t."tenantId" = c."tenantId"), 0)) END;

-- Every step a commission goes through. Append-only.
CREATE TABLE "commission_events" (
    "id" UUID NOT NULL,
    "commissionId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "lifecycle" TEXT NOT NULL,
    "note" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "commission_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "commission_events_commissionId_createdAt_idx" ON "commission_events"("commissionId", "createdAt");
CREATE INDEX "commission_events_tenantId_createdAt_idx" ON "commission_events"("tenantId", "createdAt");
CREATE TRIGGER "commission_events_no_change" BEFORE UPDATE OR DELETE ON "commission_events" FOR EACH ROW EXECUTE FUNCTION "financial_record_immutable"();

-- A cancellation of part of a booking (one traveller, one item): how much commission it took back. Append-only; the
-- running adjustment on the commission is the sum of these rows.
CREATE TABLE "commission_adjustments" (
    "id" UUID NOT NULL,
    "commissionId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "travellerId" UUID,
    "itemId" UUID,
    "reference" TEXT NOT NULL,
    "bookingValuePaise" INTEGER NOT NULL,
    "cancelledValuePaise" INTEGER NOT NULL,
    "paidSlicePaise" INTEGER NOT NULL,
    "refundPaise" INTEGER NOT NULL,
    "feePaise" INTEGER NOT NULL,
    "valueBps" INTEGER NOT NULL,
    "refundedBps" INTEGER NOT NULL,
    "deltaPaise" INTEGER NOT NULL,
    "cumulativePaise" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "commission_adjustments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "commission_adjustment_kind" CHECK ("kind" IN ('TRAVELLER_CANCEL','ITEM_CANCEL')),
    CONSTRAINT "commission_adjustment_delta" CHECK ("deltaPaise" <= 0 AND "cumulativePaise" <= 0)
);
CREATE UNIQUE INDEX "commission_adjustments_reference_key" ON "commission_adjustments"("reference");
CREATE INDEX "commission_adjustments_bookingId_idx" ON "commission_adjustments"("bookingId");
CREATE INDEX "commission_adjustments_tenantId_createdAt_idx" ON "commission_adjustments"("tenantId", "createdAt");
CREATE TRIGGER "commission_adjustments_no_change" BEFORE UPDATE OR DELETE ON "commission_adjustments" FOR EACH ROW EXECUTE FUNCTION "financial_record_immutable"();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['commission_events','commission_adjustments'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;
INSERT INTO "rls_tables" VALUES ('commission_events'), ('commission_adjustments');

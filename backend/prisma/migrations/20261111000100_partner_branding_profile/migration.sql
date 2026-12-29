-- Phase 3: a lead-based partner's own business identity on customer documents. Additive only.
ALTER TABLE "tenant_branding"
  ADD COLUMN "legalName" TEXT,
  ADD COLUMN "businessEmail" TEXT,
  ADD COLUMN "businessPhone" TEXT,
  ADD COLUMN "address" TEXT,
  ADD COLUMN "website" TEXT,
  ADD COLUMN "gstin" TEXT;
ALTER TABLE "tenant_branding" ADD CONSTRAINT "tenant_branding_gstin_format"
  CHECK ("gstin" IS NULL OR "gstin" ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');

-- The brand a quotation was issued under, frozen with its price (later logo/name changes never alter a sent quotation).
ALTER TABLE "partner_quotations" ADD COLUMN "brand" JSONB;

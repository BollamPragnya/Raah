-- Phase 9: which business's website a booking was made on. Written once, with the booking, from a host the API resolved itself.
CREATE TABLE "booking_attributions" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "hostname" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'STOREFRONT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "booking_attributions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "booking_attribution_source" CHECK ("source" IN ('STOREFRONT'))
);
CREATE UNIQUE INDEX "booking_attributions_bookingId_key" ON "booking_attributions"("bookingId");
CREATE INDEX "booking_attributions_tenantId_createdAt_idx" ON "booking_attributions"("tenantId", "createdAt");
ALTER TABLE "booking_attributions" ADD CONSTRAINT "booking_attributions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER "booking_attributions_no_change" BEFORE UPDATE OR DELETE ON "booking_attributions" FOR EACH ROW EXECUTE FUNCTION "financial_record_immutable"();
CREATE POLICY tenant_isolation ON booking_attributions USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant());
INSERT INTO "rls_tables" VALUES ('booking_attributions');

-- B2B operations: branches, tenant customers and leads; tenant attribution on bookings. Additive only.

-- Bookings default to AnytymFly Direct, so every existing code path keeps working unchanged. Adding a column with a
-- constant default does not rewrite the table.
ALTER TABLE "bookings" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-7000-8000-000000000001', ADD COLUMN "branchId" UUID;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "bookings_tenantId_createdAt_idx" ON "bookings"("tenantId", "createdAt");
CREATE INDEX "bookings_branchId_idx" ON "bookings"("branchId");

ALTER TABLE "tenant_memberships" ADD COLUMN "branchId" UUID;

CREATE TABLE "branches" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "name" TEXT NOT NULL, "code" TEXT NOT NULL,
    "city" TEXT, "phone" TEXT, "email" TEXT, "address" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE', "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "branches_tenantId_code_key" ON "branches"("tenantId", "code");
ALTER TABLE "branches" ADD CONSTRAINT "branches_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "tenant_customers" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "branchId" UUID, "userId" UUID NOT NULL,
    "name" TEXT NOT NULL, "phone" TEXT, "email" TEXT, "city" TEXT, "notes" TEXT,
    "ownerId" UUID, "source" TEXT, "consentAt" TIMESTAMP(3), "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_customers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tenant_customers_tenantId_userId_key" ON "tenant_customers"("tenantId", "userId");
CREATE INDEX "tenant_customers_tenantId_createdAt_idx" ON "tenant_customers"("tenantId", "createdAt");
CREATE INDEX "tenant_customers_tenantId_phone_idx" ON "tenant_customers"("tenantId", "phone");
CREATE INDEX "tenant_customers_tenantId_branchId_idx" ON "tenant_customers"("tenantId", "branchId");
ALTER TABLE "tenant_customers" ADD CONSTRAINT "tenant_customers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TYPE "TenantLeadStatus" AS ENUM ('NEW', 'ASSIGNED', 'CONTACTED', 'FOLLOW_UP', 'INTERESTED', 'QUOTATION_SENT', 'CONVERTED', 'LOST', 'CLOSED');

CREATE TABLE "tenant_leads" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "branchId" UUID,
    "name" TEXT NOT NULL, "phone" TEXT NOT NULL, "email" TEXT, "source" TEXT NOT NULL,
    "serviceInterest" TEXT, "destination" TEXT, "travelFrom" DATE, "travellers" INTEGER, "expectedValuePaise" INTEGER,
    "status" "TenantLeadStatus" NOT NULL DEFAULT 'NEW',
    "assigneeId" UUID, "customerId" UUID, "bookingId" UUID, "lostReason" TEXT,
    "followUpAt" TIMESTAMP(3), "closedAt" TIMESTAMP(3), "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_leads_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "tenant_leads_tenantId_status_createdAt_idx" ON "tenant_leads"("tenantId", "status", "createdAt");
CREATE INDEX "tenant_leads_tenantId_assigneeId_status_idx" ON "tenant_leads"("tenantId", "assigneeId", "status");
CREATE INDEX "tenant_leads_tenantId_followUpAt_idx" ON "tenant_leads"("tenantId", "followUpAt");
CREATE INDEX "tenant_leads_tenantId_phone_idx" ON "tenant_leads"("tenantId", "phone");
CREATE INDEX "tenant_leads_tenantId_branchId_idx" ON "tenant_leads"("tenantId", "branchId");
ALTER TABLE "tenant_leads" ADD CONSTRAINT "tenant_leads_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tenant_leads" ADD CONSTRAINT "tenant_leads_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "tenant_customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "tenant_lead_activities" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "leadId" UUID NOT NULL, "actorId" UUID,
    "kind" TEXT NOT NULL, "body" TEXT, "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_lead_activities_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "tenant_lead_activities_leadId_createdAt_idx" ON "tenant_lead_activities"("leadId", "createdAt");
CREATE INDEX "tenant_lead_activities_tenantId_createdAt_idx" ON "tenant_lead_activities"("tenantId", "createdAt");
ALTER TABLE "tenant_lead_activities" ADD CONSTRAINT "tenant_lead_activities_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "tenant_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

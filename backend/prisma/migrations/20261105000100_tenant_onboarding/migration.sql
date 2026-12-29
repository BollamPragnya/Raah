-- B2B onboarding: applications, their history, owner invites; agreement tracking on tenants. Additive only.
ALTER TABLE "tenants" ADD COLUMN "agreementAcceptedAt" TIMESTAMP(3), ADD COLUMN "agreementVersion" TEXT;

CREATE TYPE "TenantApplicationStatus" AS ENUM ('SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED', 'PROVISIONED');

CREATE TABLE "tenant_applications" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "status" "TenantApplicationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "businessName" TEXT NOT NULL,
    "type" "TenantType" NOT NULL,
    "ownerName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "registrationNumber" TEXT,
    "gstin" TEXT,
    "requestedDomain" TEXT,
    "requestedSubdomain" TEXT,
    "description" TEXT,
    "reviewNote" TEXT,
    "reviewedBy" UUID,
    "reviewedAt" TIMESTAMP(3),
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_applications_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tenant_applications_reference_key" ON "tenant_applications"("reference");
CREATE UNIQUE INDEX "tenant_applications_tenantId_key" ON "tenant_applications"("tenantId");
CREATE INDEX "tenant_applications_status_createdAt_idx" ON "tenant_applications"("status", "createdAt");
CREATE INDEX "tenant_applications_email_idx" ON "tenant_applications"("email");
ALTER TABLE "tenant_applications" ADD CONSTRAINT "tenant_applications_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- One open application per email at a time.
CREATE UNIQUE INDEX "tenant_applications_one_open_per_email" ON "tenant_applications"(lower("email")) WHERE "status" IN ('SUBMITTED', 'CHANGES_REQUESTED');

CREATE TABLE "tenant_application_events" (
    "id" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_application_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "tenant_application_events_applicationId_createdAt_idx" ON "tenant_application_events"("applicationId", "createdAt");
ALTER TABLE "tenant_application_events" ADD CONSTRAINT "tenant_application_events_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "tenant_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "tenant_invites" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "invitedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_invites_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tenant_invites_tokenHash_key" ON "tenant_invites"("tokenHash");
CREATE INDEX "tenant_invites_tenantId_idx" ON "tenant_invites"("tenantId");
ALTER TABLE "tenant_invites" ADD CONSTRAINT "tenant_invites_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

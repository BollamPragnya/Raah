-- B2B foundation: tenants and who belongs to them. Additive only; nothing existing is touched.
ALTER TYPE "UserKind" ADD VALUE IF NOT EXISTS 'TENANT';

CREATE TYPE "TenantType" AS ENUM ('PLATFORM', 'FRANCHISE', 'WHITE_LABEL');
CREATE TYPE "TenantStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'TERMINATED');

CREATE TABLE "tenants" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "TenantType" NOT NULL,
    "status" "TenantStatus" NOT NULL DEFAULT 'PENDING',
    "suspendReason" TEXT,
    "activatedAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tenants_slug_key" ON "tenants"("slug");
CREATE INDEX "tenants_type_status_idx" ON "tenants"("type", "status");
-- Exactly one PLATFORM tenant: AnytymFly's own direct business.
CREATE UNIQUE INDEX "tenants_one_platform_idx" ON "tenants"("type") WHERE "type" = 'PLATFORM';

CREATE TABLE "tenant_memberships" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_memberships_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tenant_memberships_tenantId_userId_key" ON "tenant_memberships"("tenantId", "userId");
CREATE INDEX "tenant_memberships_userId_status_idx" ON "tenant_memberships"("userId", "status");
ALTER TABLE "tenant_memberships" ADD CONSTRAINT "tenant_memberships_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AnytymFly Direct: existing B2C data is attributed to this tenant in later phases.
INSERT INTO "tenants" ("id", "slug", "name", "type", "status", "activatedAt", "updatedAt")
VALUES ('00000000-0000-7000-8000-000000000001', 'anytymfly', 'AnytymFly Direct', 'PLATFORM', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

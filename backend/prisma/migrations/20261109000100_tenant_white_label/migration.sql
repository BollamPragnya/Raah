-- White-label: branding and domains. Additive only.
CREATE TABLE "tenant_branding" (
    "tenantId" UUID NOT NULL, "displayName" TEXT NOT NULL, "logoUrl" TEXT, "faviconUrl" TEXT,
    "primaryColor" TEXT NOT NULL DEFAULT '#0679ab', "secondaryColor" TEXT NOT NULL DEFAULT '#d93f2e',
    "websiteTitle" TEXT, "websiteDescription" TEXT, "supportEmail" TEXT, "supportPhone" TEXT,
    "social" JSONB NOT NULL DEFAULT '{}', "footerText" TEXT, "updatedBy" UUID, "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_branding_pkey" PRIMARY KEY ("tenantId"),
    CONSTRAINT "branding_colors" CHECK ("primaryColor" ~ '^#[0-9a-fA-F]{6}$' AND "secondaryColor" ~ '^#[0-9a-fA-F]{6}$')
);
ALTER TABLE "tenant_branding" ADD CONSTRAINT "tenant_branding_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "tenant_domains" (
    "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "hostname" TEXT NOT NULL, "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING', "verificationToken" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3), "activatedAt" TIMESTAMP(3), "lastCheckAt" TIMESTAMP(3), "lastError" TEXT, "suspendReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_domains_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "domain_lowercase" CHECK ("hostname" = lower("hostname"))
);
CREATE INDEX "tenant_domains_tenantId_idx" ON "tenant_domains"("tenantId");
CREATE INDEX "tenant_domains_hostname_idx" ON "tenant_domains"("hostname");
ALTER TABLE "tenant_domains" ADD CONSTRAINT "tenant_domains_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Anyone may CLAIM a hostname (several unverified claims can coexist, so nobody can squat a name they do not own),
-- but only one business can ever have proven it: the first to publish the TXT proof wins.
CREATE UNIQUE INDEX "tenant_domains_one_owner_per_host" ON "tenant_domains"("hostname") WHERE "status" IN ('VERIFIED', 'ACTIVE', 'SUSPENDED');
-- A business holds a given hostname once.
CREATE UNIQUE INDEX "tenant_domains_tenantId_hostname_key" ON "tenant_domains"("tenantId", "hostname");

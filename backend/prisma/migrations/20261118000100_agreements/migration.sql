-- Phase 10: agreement documents. Templates, the agreement a business is asked to accept, and the history of both.
-- Files live in the private bucket and are served only through authenticated API calls. Additive only.

CREATE TABLE "agreement_templates" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "summary" TEXT,
    "fileKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "retiredAt" TIMESTAMP(3),
    CONSTRAINT "agreement_templates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "agreement_template_kind" CHECK ("kind" IN ('FRANCHISE','WHITE_LABEL','LEAD_BASED','GENERAL')),
    CONSTRAINT "agreement_template_status" CHECK ("status" IN ('DRAFT','PUBLISHED','RETIRED'))
);
CREATE UNIQUE INDEX "agreement_templates_kind_name_version_key" ON "agreement_templates"("kind", "name", "version");

CREATE TABLE "tenant_agreements" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "templateId" UUID,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "summary" TEXT,
    "fileKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "termsSnapshot" JSONB,
    "attachedBy" UUID,
    "attachedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedBy" UUID,
    "acceptedByName" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "acceptedIp" TEXT,
    "acceptedUserAgent" TEXT,
    "acceptedSha256" TEXT,
    "supersededAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    CONSTRAINT "tenant_agreements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tenant_agreement_status" CHECK ("status" IN ('PENDING','ACCEPTED','SUPERSEDED','VOID')),
    CONSTRAINT "tenant_agreement_accepted" CHECK (("status" IN ('ACCEPTED','SUPERSEDED') AND "acceptedAt" IS NOT NULL AND "acceptedBy" IS NOT NULL) OR "status" IN ('PENDING','VOID'))
);
CREATE INDEX "tenant_agreements_tenantId_status_idx" ON "tenant_agreements"("tenantId", "status");
-- At most one agreement of a kind waits for acceptance at a time.
CREATE UNIQUE INDEX "tenant_agreements_one_pending" ON "tenant_agreements"("tenantId", "kind") WHERE "status" = 'PENDING';
ALTER TABLE "tenant_agreements" ADD CONSTRAINT "tenant_agreements_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The document and what was accepted can never change once written; only the status moves forward.
CREATE FUNCTION "agreement_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'agreements are never deleted'; END IF;
  IF NEW."fileKey" <> OLD."fileKey" OR NEW."sha256" <> OLD."sha256" OR NEW."version" <> OLD."version" OR NEW."title" <> OLD."title" OR NEW."kind" <> OLD."kind" OR NEW."tenantId" <> OLD."tenantId" THEN
    RAISE EXCEPTION 'an agreement document cannot be changed';
  END IF;
  IF OLD."status" IN ('ACCEPTED','SUPERSEDED') AND (NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt" OR NEW."acceptedBy" IS DISTINCT FROM OLD."acceptedBy" OR NEW."acceptedSha256" IS DISTINCT FROM OLD."acceptedSha256" OR NEW."termsSnapshot" IS DISTINCT FROM OLD."termsSnapshot") THEN
    RAISE EXCEPTION 'an accepted agreement cannot be changed';
  END IF;
  IF OLD."status" IN ('SUPERSEDED','VOID') AND NEW."status" <> OLD."status" THEN RAISE EXCEPTION 'this agreement is closed'; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "tenant_agreements_guard" BEFORE UPDATE OR DELETE ON "tenant_agreements" FOR EACH ROW EXECUTE FUNCTION "agreement_guard"();
CREATE FUNCTION "template_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'agreement templates are never deleted'; END IF;
  IF NEW."fileKey" <> OLD."fileKey" OR NEW."sha256" <> OLD."sha256" OR NEW."version" <> OLD."version" THEN RAISE EXCEPTION 'a template file cannot be changed: publish a new version'; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "agreement_templates_guard" BEFORE UPDATE OR DELETE ON "agreement_templates" FOR EACH ROW EXECUTE FUNCTION "template_guard"();

CREATE TABLE "agreement_events" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "agreementId" UUID,
    "templateId" UUID,
    "kind" TEXT NOT NULL,
    "actorId" UUID,
    "actorType" TEXT NOT NULL,
    "ip" TEXT,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "agreement_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "agreement_event_actor" CHECK ("actorType" IN ('STAFF','TENANT','SYSTEM'))
);
CREATE INDEX "agreement_events_tenantId_createdAt_idx" ON "agreement_events"("tenantId", "createdAt");
CREATE INDEX "agreement_events_agreementId_idx" ON "agreement_events"("agreementId");
CREATE TRIGGER "agreement_events_no_change" BEFORE UPDATE OR DELETE ON "agreement_events" FOR EACH ROW EXECUTE FUNCTION "financial_record_immutable"();

CREATE POLICY tenant_isolation ON tenant_agreements USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant());
CREATE POLICY tenant_isolation ON agreement_events USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant());
INSERT INTO "rls_tables" VALUES ('tenant_agreements'), ('agreement_events');

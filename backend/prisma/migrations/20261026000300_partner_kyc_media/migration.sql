-- Partner KYC (K22): link a document to the media-pipeline asset it came from; latest-per-kind lookups.
ALTER TABLE "partner_documents" ADD COLUMN "mediaId" UUID;
DROP INDEX IF EXISTS "partner_documents_partnerId_idx";
CREATE INDEX "partner_documents_partnerId_kind_createdAt_idx" ON "partner_documents"("partnerId", "kind", "createdAt");

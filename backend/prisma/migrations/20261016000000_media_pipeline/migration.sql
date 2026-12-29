-- One upload pipeline for every purpose: who owns a file, what it is for, where it lives and the scan verdict.
ALTER TYPE "MediaStatus" ADD VALUE 'REJECTED';

ALTER TABLE "media" ADD COLUMN     "bucket" TEXT NOT NULL DEFAULT 'public',
ADD COLUMN     "originalName" TEXT,
ADD COLUMN     "ownerId" UUID,
ADD COLUMN     "ownerType" TEXT,
ADD COLUMN     "purpose" TEXT NOT NULL DEFAULT 'CATALOGUE',
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "scanStatus" TEXT;

CREATE INDEX "media_ownerType_ownerId_idx" ON "media"("ownerType", "ownerId");

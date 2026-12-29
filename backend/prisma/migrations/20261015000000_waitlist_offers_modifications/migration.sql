-- AlterTable
ALTER TABLE "waitlist_entries" ADD COLUMN     "offeredBy" UUID,
ADD COLUMN     "extensions" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "acceptedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "modifications" ADD COLUMN     "feePaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "quoteHash" TEXT;

-- Events: room occupancy pricing (single supplement, triple share, child) and the booking window.
-- AlterTable
ALTER TABLE "events" ADD COLUMN     "childPricePaise" INTEGER,
ADD COLUMN     "salesCloseAt" TIMESTAMP(3),
ADD COLUMN     "salesOpenAt" TIMESTAMP(3),
ADD COLUMN     "singleSupplementPaise" INTEGER,
ADD COLUMN     "tripleSharingPaise" INTEGER;

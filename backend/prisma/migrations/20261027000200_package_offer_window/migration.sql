-- Offers with a start and end date: the worker applies and removes the reduced price on those dates.
ALTER TABLE "packages" ADD COLUMN "offerPricePaise" INTEGER,
ADD COLUMN "offerStartsAt" TIMESTAMP(3),
ADD COLUMN "offerEndsAt" TIMESTAMP(3);

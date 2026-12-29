-- Offers for experiences and cruises, same shape as packages.
ALTER TABLE "experiences" ADD COLUMN "originalPricePaise" INTEGER,
ADD COLUMN "offerPricePaise" INTEGER,
ADD COLUMN "offerStartsAt" TIMESTAMP(3),
ADD COLUMN "offerEndsAt" TIMESTAMP(3);
ALTER TABLE "cruises" ADD COLUMN "originalPricePaise" INTEGER,
ADD COLUMN "offerPricePaise" INTEGER,
ADD COLUMN "offerStartsAt" TIMESTAMP(3),
ADD COLUMN "offerEndsAt" TIMESTAMP(3);

-- Offers tab: a package on offer keeps its price before the reduction.
ALTER TABLE "packages" ADD COLUMN "originalPricePaise" INTEGER;

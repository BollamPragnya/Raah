ALTER TABLE "users" ADD COLUMN "country" TEXT, ADD COLUMN "preferredCurrency" TEXT;

CREATE TABLE "fx_rates" (
  "currency" TEXT NOT NULL,
  "perInr" DOUBLE PRECISION NOT NULL,
  "source" TEXT NOT NULL,
  "fetchedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "fx_rates_pkey" PRIMARY KEY ("currency")
);

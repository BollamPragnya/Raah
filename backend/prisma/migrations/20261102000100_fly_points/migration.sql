-- Fly Points: points that come in form lots that expire 24 months later; spent points record the payment they paid
-- for and the lots they used, so a refund gives them back with their original expiry.
ALTER TABLE "loyalty_entries" ADD COLUMN "orderId" UUID;
ALTER TABLE "loyalty_entries" ADD COLUMN "remaining" INTEGER;
ALTER TABLE "loyalty_entries" ADD COLUMN "expiresAt" TIMESTAMP(3);
ALTER TABLE "loyalty_entries" ADD COLUMN "expiryNotifiedAt" TIMESTAMP(3);
ALTER TABLE "loyalty_entries" ADD COLUMN "lots" JSONB;
CREATE INDEX "loyalty_entries_userId_expiresAt_idx" ON "loyalty_entries"("userId", "expiresAt");
CREATE INDEX "loyalty_entries_orderId_idx" ON "loyalty_entries"("orderId");
CREATE INDEX "loyalty_entries_bookingId_idx" ON "loyalty_entries"("bookingId");

CREATE TABLE "loyalty_rates" (
    "category" TEXT NOT NULL,
    "paisePerPoint" INTEGER NOT NULL,
    "updatedBy" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "loyalty_rates_pkey" PRIMARY KEY ("category")
);

-- Balances from before lots existed become one opening lot per customer, expiring 24 months from today.
INSERT INTO "loyalty_entries" ("id", "userId", "kind", "points", "reference", "note", "remaining", "expiresAt", "createdAt")
SELECT gen_random_uuid(), "userId", 'CARRY', 0, 'loyalty:carry:' || "userId", 'Points held before Fly Points', "points", now() + interval '24 months', now()
FROM "loyalty_accounts" WHERE "points" > 0;

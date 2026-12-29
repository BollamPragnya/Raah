-- Consultant bookings paid through Razorpay Payment Links; refunds above a limit need a second approver.
ALTER TABLE "bookings" ADD COLUMN "category" TEXT,
ADD COLUMN "leadId" UUID,
ADD COLUMN "createdBy" UUID,
ADD COLUMN "advancePaise" INTEGER,
ADD COLUMN "listPricePaise" INTEGER,
ADD COLUMN "priceApproval" TEXT,
ADD COLUMN "priceApprovedBy" UUID,
ADD COLUMN "tcsPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "panEnc" TEXT,
ADD COLUMN "docsSentAt" TIMESTAMP(3);

CREATE INDEX "bookings_leadId_idx" ON "bookings"("leadId");
CREATE INDEX "bookings_createdBy_createdAt_idx" ON "bookings"("createdBy", "createdAt");

ALTER TABLE "refunds" ADD COLUMN "approvedBy" UUID,
ADD COLUMN "approvedAt" TIMESTAMP(3);

-- What existing bookings sell, from their first item.
UPDATE "bookings" b SET "category" = CASE i."productType"
    WHEN 'PACKAGE' THEN 'packages' WHEN 'CUSTOM_PACKAGE' THEN 'packages' WHEN 'EXPERIENCE' THEN 'experiences'
    WHEN 'CRUISE' THEN 'cruises' WHEN 'CRUISE_SAILING' THEN 'cruise-sailings' WHEN 'FLIGHT' THEN 'flights'
    WHEN 'HOTEL' THEN 'hotels' WHEN 'ROOM_TYPE' THEN 'hotels' ELSE NULL END
FROM (SELECT DISTINCT ON ("bookingId") "bookingId", "productType" FROM "booking_items" ORDER BY "bookingId", "id") i
WHERE i."bookingId" = b."id" AND b."category" IS NULL;

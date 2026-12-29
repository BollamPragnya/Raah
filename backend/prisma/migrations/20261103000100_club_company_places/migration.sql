-- Company memberships: places held by named employees, employee-only or family places, and extra places bought later.
ALTER TABLE "club_plans" ADD COLUMN "employeeFeePaise" INTEGER;
ALTER TABLE "club_memberships" ADD COLUMN "seatType" TEXT;
UPDATE "club_memberships" SET "seatType" = 'FAMILY' WHERE "companyName" IS NOT NULL AND "seatType" IS NULL;

CREATE TABLE "club_seats" (
    "id" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "slot" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "addedBy" UUID NOT NULL,
    "removedBy" UUID,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    CONSTRAINT "club_seats_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "club_seats_number_key" ON "club_seats"("number");
CREATE INDEX "club_seats_membershipId_slot_idx" ON "club_seats"("membershipId", "slot");
CREATE INDEX "club_seats_userId_status_idx" ON "club_seats"("userId", "status");
CREATE INDEX "club_seats_membershipId_phone_status_idx" ON "club_seats"("membershipId", "phone", "status");
-- A place has one employee at a time, and a phone holds one place per company.
CREATE UNIQUE INDEX "club_seats_active_slot" ON "club_seats"("membershipId", "slot") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "club_seats_active_phone" ON "club_seats"("membershipId", "phone") WHERE "status" = 'ACTIVE';
ALTER TABLE "club_seats" ADD CONSTRAINT "club_seats_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "club_memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "club_place_purchases" (
    "id" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "places" INTEGER NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "club_place_purchases_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "club_place_purchases_bookingId_key" ON "club_place_purchases"("bookingId");
ALTER TABLE "club_place_purchases" ADD CONSTRAINT "club_place_purchases_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "club_memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

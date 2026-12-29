-- Club membership: plans edited in admin (sold only once they have a fee) and the memberships sold.
CREATE TABLE "club_plans" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT,
    "tenureYears" INTEGER NOT NULL,
    "lifetime" BOOLEAN NOT NULL DEFAULT true,
    "feePaise" INTEGER,
    "yearlyFeePaise" INTEGER NOT NULL DEFAULT 0,
    "discountBps" INTEGER NOT NULL DEFAULT 0,
    "maxDiscountPaise" INTEGER,
    "bonusBps" INTEGER NOT NULL DEFAULT 0,
    "coverage" TEXT[],
    "priority" INTEGER NOT NULL DEFAULT 1,
    "corporate" BOOLEAN NOT NULL DEFAULT false,
    "highlights" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "club_plans_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "club_plans_slug_key" ON "club_plans"("slug");

CREATE TABLE "club_memberships" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "terms" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "bookingId" UUID NOT NULL,
    "leadId" UUID,
    "companyName" TEXT,
    "seats" INTEGER NOT NULL DEFAULT 1,
    "startsAt" TIMESTAMP(3),
    "vipEndsAt" TIMESTAMP(3),
    "paidThrough" TIMESTAMP(3),
    "benefitUsedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "club_memberships_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "club_memberships_number_key" ON "club_memberships"("number");
CREATE UNIQUE INDEX "club_memberships_bookingId_key" ON "club_memberships"("bookingId");
CREATE INDEX "club_memberships_userId_status_idx" ON "club_memberships"("userId", "status");
CREATE INDEX "club_memberships_status_paidThrough_idx" ON "club_memberships"("status", "paidThrough");
ALTER TABLE "club_memberships" ADD CONSTRAINT "club_memberships_planId_fkey" FOREIGN KEY ("planId") REFERENCES "club_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The seven plans, with no fee yet: nothing can be sold until an admin sets one.
INSERT INTO "club_plans" ("id", "slug", "name", "tagline", "tenureYears", "lifetime", "coverage", "priority", "corporate", "highlights", "sortOrder", "updatedAt") VALUES
 (gen_random_uuid(), 'life-time-5-years-vip-india', 'Life Time Club + 5 Years VIP – India', 'Five years of VIP benefits on trips across India, then Life Time Club status.', 5, true, ARRAY['india'], 1, false, ARRAY[]::TEXT[], 1, now()),
 (gen_random_uuid(), 'vip-black', 'VIP Black', 'Our five-year VIP plan for India, with first place in the queue.', 5, false, ARRAY['india'], 3, false, ARRAY[]::TEXT[], 2, now()),
 (gen_random_uuid(), 'life-time-10-years-vip-india', 'Life Time Club + 10 Years VIP – India', 'Ten years of VIP benefits on trips across India, then Life Time Club status.', 10, true, ARRAY['india'], 1, false, ARRAY[]::TEXT[], 3, now()),
 (gen_random_uuid(), 'life-time-10-years-vip-asia', 'Life Time Club + 10 Years VIP – Asia', 'Ten years of VIP benefits across India and Asia, then Life Time Club status.', 10, true, ARRAY['india','thailand','bali','indonesia','malaysia','vietnam','singapore','japan','sri lanka','maldives','nepal','bhutan','cambodia'], 2, false, ARRAY[]::TEXT[], 4, now()),
 (gen_random_uuid(), 'thailand-life-time-30-years-vip', 'Thailand Plan – Life Time Club + 30 Years VIP', 'Thirty years of VIP benefits for travellers who keep going back to Thailand and Asia.', 30, true, ARRAY['india','thailand','bali','indonesia','malaysia','vietnam','singapore','japan','sri lanka','maldives','nepal','bhutan','cambodia'], 2, false, ARRAY[]::TEXT[], 5, now()),
 (gen_random_uuid(), 'life-time-30-years-vip-worldwide', 'Life Time Club + 30 Years VIP – Worldwide', 'Thirty years of VIP benefits wherever we can take you, then Life Time Club status.', 30, true, ARRAY[]::TEXT[], 3, false, ARRAY[]::TEXT[], 6, now()),
 (gen_random_uuid(), 'corporate-plan', 'Corporate Plan', 'Member benefits for your employees and their families, priced per family.', 10, true, ARRAY[]::TEXT[], 2, true, ARRAY[]::TEXT[], 7, now());

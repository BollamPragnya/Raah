-- Admin-authored offer cards, one service each, shown on that service's page and in the home strip.
CREATE TABLE "service_offers" (
    "id" UUID NOT NULL,
    "service" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "highlight" TEXT,
    "couponCode" TEXT,
    "description" TEXT,
    "terms" TEXT[],
    "ctaLabel" TEXT,
    "ctaUrl" TEXT,
    "imageMediaId" UUID,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3),
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "service_offers_pkey" PRIMARY KEY ("id")
);

-- Who changed what and when, so the admin can see an offer's whole history.
CREATE TABLE "service_offer_revisions" (
    "id" UUID NOT NULL,
    "offerId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" UUID,
    "actorName" TEXT,
    "snapshot" JSONB NOT NULL,
    "changed" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_offer_revisions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "service_offers_service_status_startsAt_endsAt_idx" ON "service_offers"("service", "status", "startsAt", "endsAt");
CREATE INDEX "service_offers_status_sortOrder_idx" ON "service_offers"("status", "sortOrder");
CREATE INDEX "service_offer_revisions_offerId_createdAt_idx" ON "service_offer_revisions"("offerId", "createdAt");

ALTER TABLE "service_offer_revisions" ADD CONSTRAINT "service_offer_revisions_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "service_offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

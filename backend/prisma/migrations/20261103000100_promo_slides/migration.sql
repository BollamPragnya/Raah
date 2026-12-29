-- CreateTable
CREATE TABLE "promo_slides" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "badge" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "subline" TEXT,
    "highlightPrefix" TEXT,
    "highlightText" TEXT NOT NULL,
    "perks" JSONB NOT NULL DEFAULT '[]',
    "ctaLabel" TEXT NOT NULL,
    "ctaUrl" TEXT NOT NULL,
    "photoMediaId" UUID NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promo_slides_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "promo_slides_active_startsAt_endsAt_idx" ON "promo_slides"("active", "startsAt", "endsAt");


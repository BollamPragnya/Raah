-- Events: dated trips sold around a festival, concert, race or show, with their own section on the website.
-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "tagline" TEXT,
    "summary" TEXT,
    "description" JSONB,
    "destinationId" UUID NOT NULL,
    "venue" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "durationNights" INTEGER NOT NULL DEFAULT 0,
    "basePricePaise" INTEGER NOT NULL,
    "originalPricePaise" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "priceNote" TEXT,
    "isInternational" BOOLEAN NOT NULL DEFAULT false,
    "seatsNote" TEXT,
    "tags" TEXT[],
    "inclusions" TEXT[],
    "exclusions" TEXT[],
    "heroMediaId" UUID,
    "gallery" JSONB,
    "highlights" JSONB,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_days" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "dayNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "event_days_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "events_slug_key" ON "events"("slug");

-- CreateIndex
CREATE INDEX "events_destinationId_status_idx" ON "events"("destinationId", "status");

-- CreateIndex
CREATE INDEX "events_status_startDate_idx" ON "events"("status", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "event_days_eventId_dayNumber_key" ON "event_days"("eventId", "dayNumber");

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "destinations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_days" ADD CONSTRAINT "event_days_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

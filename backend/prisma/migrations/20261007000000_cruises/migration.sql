-- AlterTable
ALTER TABLE "batches" ADD COLUMN     "cruiseId" UUID;

-- CreateTable
CREATE TABLE "cruises" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "description" JSONB,
    "destinationId" UUID NOT NULL,
    "cruiseLine" TEXT,
    "shipName" TEXT,
    "embarkPort" TEXT,
    "disembarkPort" TEXT,
    "durationDays" INTEGER NOT NULL,
    "durationNights" INTEGER NOT NULL DEFAULT 0,
    "basePricePaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "isInternational" BOOLEAN NOT NULL DEFAULT false,
    "tags" TEXT[],
    "inclusions" TEXT[],
    "exclusions" TEXT[],
    "heroMediaId" UUID,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "ratingAvg" DOUBLE PRECISION,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "cruises_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cruise_stops" (
    "id" UUID NOT NULL,
    "cruiseId" UUID NOT NULL,
    "dayNumber" INTEGER NOT NULL,
    "port" TEXT NOT NULL,
    "isSeaDay" BOOLEAN NOT NULL DEFAULT false,
    "arrival" TEXT,
    "departure" TEXT,
    "description" TEXT,

    CONSTRAINT "cruise_stops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cruise_cabins" (
    "id" UUID NOT NULL,
    "cruiseId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "maxOccupancy" INTEGER NOT NULL DEFAULT 2,
    "pricePaise" INTEGER NOT NULL,
    "amenities" TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "cruise_cabins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cruises_slug_key" ON "cruises"("slug");

-- CreateIndex
CREATE INDEX "cruises_destinationId_status_idx" ON "cruises"("destinationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "cruise_stops_cruiseId_dayNumber_key" ON "cruise_stops"("cruiseId", "dayNumber");

-- CreateIndex
CREATE INDEX "cruise_cabins_cruiseId_idx" ON "cruise_cabins"("cruiseId");

-- CreateIndex
CREATE INDEX "batches_cruiseId_startDate_idx" ON "batches"("cruiseId", "startDate");

-- AddForeignKey
ALTER TABLE "cruises" ADD CONSTRAINT "cruises_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "destinations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cruise_stops" ADD CONSTRAINT "cruise_stops_cruiseId_fkey" FOREIGN KEY ("cruiseId") REFERENCES "cruises"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cruise_cabins" ADD CONSTRAINT "cruise_cabins_cruiseId_fkey" FOREIGN KEY ("cruiseId") REFERENCES "cruises"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_cruiseId_fkey" FOREIGN KEY ("cruiseId") REFERENCES "cruises"("id") ON DELETE SET NULL ON UPDATE CASCADE;


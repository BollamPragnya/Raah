-- Partners propose photos for their hotel, rooms and other products; room types get photos of their own.
ALTER TABLE "room_types" ADD COLUMN     "gallery" JSONB,
ADD COLUMN     "heroMediaId" UUID;

CREATE TABLE "partner_photo_sets" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "productType" TEXT NOT NULL,
    "productId" UUID NOT NULL,
    "heroMediaId" UUID,
    "items" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_photo_sets_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "partner_photo_sets_partnerId_status_idx" ON "partner_photo_sets"("partnerId", "status");
CREATE INDEX "partner_photo_sets_status_idx" ON "partner_photo_sets"("status");
CREATE INDEX "partner_photo_sets_productType_productId_idx" ON "partner_photo_sets"("productType", "productId");

ALTER TABLE "partner_photo_sets" ADD CONSTRAINT "partner_photo_sets_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

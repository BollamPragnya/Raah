-- Booking documents (generated and uploaded) and the per-booking delivery log that proves what was sent.
ALTER TABLE "documents" ADD COLUMN "title" TEXT,
ADD COLUMN "uploadedBy" UUID;

ALTER TABLE "notification_log" ADD COLUMN "bookingId" UUID,
ADD COLUMN "dedupeKey" TEXT;

CREATE UNIQUE INDEX "notification_log_dedupeKey_key" ON "notification_log"("dedupeKey");
CREATE INDEX "notification_log_bookingId_createdAt_idx" ON "notification_log"("bookingId", "createdAt");

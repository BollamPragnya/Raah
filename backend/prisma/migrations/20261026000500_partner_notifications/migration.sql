-- Partner bell (K24): notifications per partner, with read state per person.
CREATE TABLE "partner_notifications" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "link" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_notifications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "partner_notification_reads" (
    "notificationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_notification_reads_pkey" PRIMARY KEY ("notificationId","userId")
);

CREATE INDEX "partner_notifications_partnerId_createdAt_idx" ON "partner_notifications"("partnerId", "createdAt" DESC);
CREATE INDEX "partner_notification_reads_userId_idx" ON "partner_notification_reads"("userId");

ALTER TABLE "partner_notifications" ADD CONSTRAINT "partner_notifications_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "partner_notification_reads" ADD CONSTRAINT "partner_notification_reads_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "partner_notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

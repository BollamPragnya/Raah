-- Follow-ups: a request waiting on the customer is parked until a set time and stops counting against the owner's limit.
ALTER TABLE "leads" ADD COLUMN "followUpAt" TIMESTAMP(3),
ADD COLUMN "followUps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "followUpNotifiedAt" TIMESTAMP(3);

CREATE INDEX "leads_assigneeId_followUpAt_idx" ON "leads"("assigneeId", "followUpAt");

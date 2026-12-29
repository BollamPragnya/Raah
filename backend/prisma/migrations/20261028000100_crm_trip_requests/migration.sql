-- AlterEnum
ALTER TYPE "LeadStatus" ADD VALUE 'CANCELLED';

-- AlterTable
ALTER TABLE "consultant_profiles" ADD COLUMN     "maxOpen" INTEGER NOT NULL DEFAULT 25,
ADD COLUMN     "teams" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "bookingId" UUID,
ADD COLUMN     "budgetMaxPaise" INTEGER,
ADD COLUMN     "budgetMinPaise" INTEGER,
ADD COLUMN     "channel" TEXT NOT NULL DEFAULT 'WEB',
ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "consentAt" TIMESTAMP(3),
ADD COLUMN     "consentVersion" TEXT,
ADD COLUMN     "datesFlexible" BOOLEAN,
ADD COLUMN     "lossReason" TEXT,
ADD COLUMN     "originCity" TEXT,
ADD COLUMN     "priority" TEXT NOT NULL DEFAULT 'NORMAL',
ADD COLUMN     "productId" TEXT,
ADD COLUMN     "productTitle" TEXT,
ADD COLUMN     "productType" TEXT,
ADD COLUMN     "productUrl" TEXT,
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "selection" JSONB,
ADD COLUMN     "team" TEXT NOT NULL DEFAULT 'holidays',
ADD COLUMN     "travelFrom" DATE,
ADD COLUMN     "travelTo" DATE,
ADD COLUMN     "tripType" TEXT;

-- AlterTable
ALTER TABLE "sla_timers" ADD COLUMN     "policy" TEXT,
ADD COLUMN     "secondDueAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "lead_submissions" (
    "key" TEXT NOT NULL,
    "leadId" UUID NOT NULL,
    "merged" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_submissions_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "crm_teams" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "workDays" INTEGER[],
    "startMin" INTEGER NOT NULL DEFAULT 540,
    "endMin" INTEGER NOT NULL DEFAULT 1260,
    "allHours" BOOLEAN NOT NULL DEFAULT false,
    "holidays" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_teams_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ops_tasks" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "bookingId" UUID,
    "bookingRef" TEXT,
    "userId" UUID,
    "phone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assigneeId" UUID,
    "dueAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "doneBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ops_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lead_submissions_createdAt_idx" ON "lead_submissions"("createdAt");

-- CreateIndex
CREATE INDEX "ops_tasks_status_createdAt_idx" ON "ops_tasks"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "leads_reference_key" ON "leads"("reference");

-- CreateIndex
CREATE INDEX "leads_userId_status_idx" ON "leads"("userId", "status");

-- CreateIndex
CREATE INDEX "leads_team_status_assigneeId_idx" ON "leads"("team", "status", "assigneeId");

-- CreateIndex
CREATE INDEX "leads_productType_productId_idx" ON "leads"("productType", "productId");

-- AddForeignKey
ALTER TABLE "lead_submissions" ADD CONSTRAINT "lead_submissions_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: every existing request gets a reference, a team and a channel; closed ones get closedAt.
UPDATE "leads" SET "reference" = 'EQ-' || to_char("createdAt", 'YY') || '-' || upper(substr(md5("id"::text), 1, 6)) WHERE "reference" IS NULL;
UPDATE "leads" SET "team" = 'booking-desk' WHERE "source" IN ('BOOKING_ENQUIRY', 'MISSED_CALL');
UPDATE "leads" SET "team" = 'services' WHERE "source" = 'SERVICE_ENQUIRY';
UPDATE "leads" SET "channel" = CASE "source" WHEN 'WHATSAPP' THEN 'WHATSAPP' WHEN 'MISSED_CALL' THEN 'PHONE' WHEN 'MANUAL' THEN 'STAFF' ELSE 'WEB' END;
UPDATE "leads" SET "closedAt" = "updatedAt" WHERE "status" IN ('WON', 'LOST', 'DUPLICATE') AND "closedAt" IS NULL;

-- Timers: levels are now 1 and 2 (were minutes 45 and 60); open timers get their second level 15 minutes after the first, as before.
UPDATE "sla_timers" SET "escalatedLevel" = CASE "escalatedLevel" WHEN 45 THEN 1 WHEN 60 THEN 2 ELSE "escalatedLevel" END, "policy" = COALESCE("policy", 'legacy');
UPDATE "sla_timers" SET "secondDueAt" = "dueAt" + interval '15 minutes' WHERE "secondDueAt" IS NULL;
CREATE INDEX "sla_timers_open_second_idx" ON "sla_timers"("satisfiedAt", "secondDueAt");

-- Routing teams and their hours (IST): editable in Admin > Consultant shifts.
INSERT INTO "crm_teams" ("key", "name", "workDays", "startMin", "endMin", "allHours", "holidays", "updatedAt") VALUES
  ('booking-desk', 'Booking desk', ARRAY[0,1,2,3,4,5,6], 0, 1440, true, ARRAY[]::TEXT[], CURRENT_TIMESTAMP),
  ('holidays', 'Holidays', ARRAY[1,2,3,4,5,6], 540, 1260, false, ARRAY[]::TEXT[], CURRENT_TIMESTAMP),
  ('services', 'Services', ARRAY[1,2,3,4,5,6], 540, 1260, false, ARRAY[]::TEXT[], CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Staff search by name, phone or reference without scanning the whole table.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "leads_name_trgm_idx" ON "leads" USING gin ("name" gin_trgm_ops);
CREATE INDEX "leads_phone_trgm_idx" ON "leads" USING gin ("phone" gin_trgm_ops);

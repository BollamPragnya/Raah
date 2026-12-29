-- Fly Points settings edited in admin. Each lot of points keeps the value it was earned at, so a new point value applies
-- only to points earned afterwards. Everything held today was earned at 25 paise a point (2,500 paise per 100 points).
ALTER TABLE "loyalty_entries" ADD COLUMN "paisePer100Points" INTEGER;
ALTER TABLE "loyalty_entries" ADD COLUMN "valuePaise" INTEGER;

UPDATE "loyalty_entries" SET "paisePer100Points" = 2500 WHERE "remaining" IS NOT NULL;
UPDATE "loyalty_entries" SET "valuePaise" = ABS("points") * 25 WHERE "kind" IN ('SPEND', 'RETURN', 'REDEEM', 'EXPIRE');
-- Spent and expired lots record the value of the points they used.
UPDATE "loyalty_entries" e SET "lots" = (
  SELECT jsonb_agg(l || jsonb_build_object('paisePer100Points', 2500)) FROM jsonb_array_elements(e."lots") l
) WHERE e."lots" IS NOT NULL AND jsonb_typeof(e."lots") = 'array';

CREATE TABLE "loyalty_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "paisePer100Points" INTEGER NOT NULL DEFAULT 2500,
    "maxShareBps" INTEGER NOT NULL DEFAULT 2000,
    "minRedeemPoints" INTEGER NOT NULL DEFAULT 100,
    "expiryMonths" INTEGER NOT NULL DEFAULT 24,
    "expiryNoticeDays" INTEGER NOT NULL DEFAULT 30,
    "tiers" JSONB NOT NULL,
    "updatedBy" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "loyalty_settings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "loyalty_settings" ("id", "tiers", "updatedAt") VALUES ('default', '[
  {"tier":"MEMBER","minQualifyingPoints":0,"earnBps":10000},
  {"tier":"SILVER","minQualifyingPoints":1000,"earnBps":12500},
  {"tier":"GOLD","minQualifyingPoints":5000,"earnBps":15000},
  {"tier":"PLATINUM","minQualifyingPoints":15000,"earnBps":20000}
]'::jsonb, now());

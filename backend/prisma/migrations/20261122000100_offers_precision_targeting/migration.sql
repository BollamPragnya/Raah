-- Add precision multi-service targeting rules to coupons and service offers
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "targetingRules" JSONB;
ALTER TABLE "service_offers" ADD COLUMN IF NOT EXISTS "targetingRules" JSONB;


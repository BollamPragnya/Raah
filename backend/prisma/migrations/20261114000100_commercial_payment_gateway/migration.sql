-- Phase 6: online payment of commercial fees. Additive only.
ALTER TABLE "commercial_payments" ADD COLUMN "checkout" JSONB, ADD COLUMN "expiresAt" TIMESTAMP(3), ADD COLUMN "createdBy" UUID;
-- Receipts and tax invoices for fees that are not subscription periods (joining fee, deposit receipt, additional services).
ALTER TABLE "tenant_invoices" ADD COLUMN "paymentId" UUID;

-- AlterTable
ALTER TABLE "corporate_charges" ADD COLUMN     "refundInvoicedPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "refundedPaise" INTEGER NOT NULL DEFAULT 0;


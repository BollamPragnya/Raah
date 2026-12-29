-- Removes the Waitlist, Visa, Add-ons and insurance, Corporate accounts, Channel manager and AI copilot features.
-- Destructive: the rows in these tables are lost.

-- DropForeignKey
ALTER TABLE "waitlist_entries" DROP CONSTRAINT "waitlist_entries_departureId_fkey";

-- DropForeignKey
ALTER TABLE "visa_documents" DROP CONSTRAINT "visa_documents_applicationId_fkey";

-- DropForeignKey
ALTER TABLE "document_view_log" DROP CONSTRAINT "document_view_log_documentId_fkey";

-- DropForeignKey
ALTER TABLE "company_members" DROP CONSTRAINT "company_members_companyId_fkey";

-- DropForeignKey
ALTER TABLE "booking_approvals" DROP CONSTRAINT "booking_approvals_companyId_fkey";

-- DropForeignKey
ALTER TABLE "corporate_invoices" DROP CONSTRAINT "corporate_invoices_companyId_fkey";

-- DropForeignKey
ALTER TABLE "channel_sync_log" DROP CONSTRAINT "channel_sync_log_connectionId_fkey";

-- DropTable
DROP TABLE "waitlist_entries";

-- DropTable
DROP TABLE "visa_requirements";

-- DropTable
DROP TABLE "visa_applications";

-- DropTable
DROP TABLE "visa_documents";

-- DropTable
DROP TABLE "document_view_log";

-- DropTable
DROP TABLE "addon_products";

-- DropTable
DROP TABLE "insurance_policies";

-- DropTable
DROP TABLE "copilot_sessions";

-- DropTable
DROP TABLE "prompt_templates";

-- DropTable
DROP TABLE "companies";

-- DropTable
DROP TABLE "company_members";

-- DropTable
DROP TABLE "booking_approvals";

-- DropTable
DROP TABLE "corporate_charges";

-- DropTable
DROP TABLE "corporate_invoices";

-- DropTable
DROP TABLE "channel_connections";

-- DropTable
DROP TABLE "channel_state";

-- DropTable
DROP TABLE "channel_sync_log";

-- DropEnum
DROP TYPE "WaitlistStatus";


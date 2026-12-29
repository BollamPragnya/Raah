-- AlterEnum
ALTER TYPE "RoleName" ADD VALUE 'PARTNER';

-- AlterEnum
ALTER TYPE "UserKind" ADD VALUE 'PARTNER';

-- AlterTable
ALTER TABLE "partner_contacts" ADD COLUMN     "partnerId" UUID;

-- CreateTable
CREATE TABLE "partners" (
    "id" UUID NOT NULL,
    "legalName" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'HOTEL',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT,
    "whatsapp" TEXT,
    "destinationId" UUID,
    "gstin" TEXT,
    "pan" TEXT,
    "commissionBps" INTEGER NOT NULL DEFAULT 1500,
    "bankHolder" TEXT,
    "bankName" TEXT,
    "bankIfsc" TEXT,
    "bankAccountLast4" TEXT,
    "bankAccountEnc" TEXT,
    "agreementVersion" TEXT,
    "agreedAt" TIMESTAMP(3),
    "agreedName" TEXT,
    "agreedIp" TEXT,
    "reviewNote" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_users" (
    "userId" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'OWNER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_users_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "partner_products" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "productType" TEXT NOT NULL,
    "productId" UUID NOT NULL,
    "commissionBps" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_listings" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "entityType" TEXT NOT NULL,
    "productId" UUID,
    "data" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "reviewNote" TEXT,
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" UUID,
    "publishedId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_rates" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "productType" TEXT NOT NULL,
    "productId" UUID NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "costPaise" INTEGER NOT NULL,
    "minStay" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_blocked_dates" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "productType" TEXT,
    "productId" UUID,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "reason" TEXT,
    "source" TEXT NOT NULL DEFAULT 'PARTNER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_blocked_dates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_documents" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payables" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "bookingItemId" UUID NOT NULL,
    "grossPaise" INTEGER NOT NULL,
    "commissionPaise" INTEGER NOT NULL,
    "netPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACCRUED',
    "batchId" UUID,
    "accruedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlement_batches" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "totalPaise" INTEGER NOT NULL DEFAULT 0,
    "createdBy" UUID,
    "approvedBy" UUID,
    "approvedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settlement_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_settlements" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "payableCount" INTEGER NOT NULL,
    "statementKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "utr" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_accounts" (
    "userId" UUID NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 0,
    "lifetimePoints" INTEGER NOT NULL DEFAULT 0,
    "tier" TEXT NOT NULL DEFAULT 'MEMBER',
    "tierSince" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_accounts_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "loyalty_entries" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "reference" TEXT NOT NULL,
    "bookingId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "gstin" TEXT,
    "billingEmail" TEXT NOT NULL,
    "billingAddress" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "creditLimitPaise" INTEGER NOT NULL DEFAULT 0,
    "creditUsedPaise" INTEGER NOT NULL DEFAULT 0,
    "maxPerBookingPaise" INTEGER,
    "approvalAbovePaise" INTEGER,
    "allowedProducts" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_members" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'EMPLOYEE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_approvals" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "requesterId" UUID NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedBy" UUID,
    "decidedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corporate_charges" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "bookingRef" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "invoiceId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corporate_charges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corporate_invoices" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "lines" JSONB NOT NULL,
    "documentKey" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corporate_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_bookings" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "organiserId" UUID NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_shares" (
    "id" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "memberName" TEXT NOT NULL,
    "memberContact" TEXT,
    "amountPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "tokenHash" TEXT NOT NULL,
    "paymentOrderId" UUID,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_shares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_transfers" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "fromUserId" UUID NOT NULL,
    "toUserId" UUID NOT NULL,
    "feePaise" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_media" (
    "id" UUID NOT NULL,
    "reviewId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "caption" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "reviewedBy" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_connections" (
    "id" UUID NOT NULL,
    "partnerId" UUID,
    "channel" TEXT NOT NULL,
    "productType" TEXT NOT NULL,
    "productId" UUID NOT NULL,
    "externalId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "lastSyncAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_sync_log" (
    "id" UUID NOT NULL,
    "connectionId" UUID NOT NULL,
    "direction" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "date" DATE,
    "ours" JSONB,
    "theirs" JSONB,
    "outcome" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_sync_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partners_status_idx" ON "partners"("status");

-- CreateIndex
CREATE INDEX "partner_users_partnerId_idx" ON "partner_users"("partnerId");

-- CreateIndex
CREATE INDEX "partner_products_partnerId_idx" ON "partner_products"("partnerId");

-- CreateIndex
CREATE UNIQUE INDEX "partner_products_productType_productId_key" ON "partner_products"("productType", "productId");

-- CreateIndex
CREATE INDEX "partner_listings_partnerId_status_idx" ON "partner_listings"("partnerId", "status");

-- CreateIndex
CREATE INDEX "partner_listings_status_idx" ON "partner_listings"("status");

-- CreateIndex
CREATE INDEX "partner_rates_partnerId_status_idx" ON "partner_rates"("partnerId", "status");

-- CreateIndex
CREATE INDEX "partner_rates_status_idx" ON "partner_rates"("status");

-- CreateIndex
CREATE INDEX "partner_blocked_dates_partnerId_idx" ON "partner_blocked_dates"("partnerId");

-- CreateIndex
CREATE INDEX "partner_documents_partnerId_idx" ON "partner_documents"("partnerId");

-- CreateIndex
CREATE INDEX "partner_documents_status_idx" ON "partner_documents"("status");

-- CreateIndex
CREATE INDEX "payables_partnerId_status_idx" ON "payables"("partnerId", "status");

-- CreateIndex
CREATE INDEX "payables_batchId_idx" ON "payables"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "payables_bookingItemId_partnerId_key" ON "payables"("bookingItemId", "partnerId");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_batches_number_key" ON "settlement_batches"("number");

-- CreateIndex
CREATE INDEX "partner_settlements_partnerId_idx" ON "partner_settlements"("partnerId");

-- CreateIndex
CREATE UNIQUE INDEX "partner_settlements_batchId_partnerId_key" ON "partner_settlements"("batchId", "partnerId");

-- CreateIndex
CREATE INDEX "loyalty_accounts_tier_idx" ON "loyalty_accounts"("tier");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_entries_reference_key" ON "loyalty_entries"("reference");

-- CreateIndex
CREATE INDEX "loyalty_entries_userId_createdAt_idx" ON "loyalty_entries"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "company_members_userId_key" ON "company_members"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "company_members_companyId_userId_key" ON "company_members"("companyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "booking_approvals_bookingId_key" ON "booking_approvals"("bookingId");

-- CreateIndex
CREATE INDEX "booking_approvals_companyId_status_idx" ON "booking_approvals"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "corporate_charges_bookingId_key" ON "corporate_charges"("bookingId");

-- CreateIndex
CREATE INDEX "corporate_charges_companyId_status_idx" ON "corporate_charges"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "corporate_invoices_number_key" ON "corporate_invoices"("number");

-- CreateIndex
CREATE UNIQUE INDEX "corporate_invoices_companyId_month_key" ON "corporate_invoices"("companyId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "group_bookings_bookingId_key" ON "group_bookings"("bookingId");

-- CreateIndex
CREATE INDEX "group_bookings_status_expiresAt_idx" ON "group_bookings"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "group_shares_tokenHash_key" ON "group_shares"("tokenHash");

-- CreateIndex
CREATE INDEX "group_shares_groupId_idx" ON "group_shares"("groupId");

-- CreateIndex
CREATE INDEX "booking_transfers_bookingId_idx" ON "booking_transfers"("bookingId");

-- CreateIndex
CREATE INDEX "review_media_reviewId_idx" ON "review_media"("reviewId");

-- CreateIndex
CREATE INDEX "review_media_status_idx" ON "review_media"("status");

-- CreateIndex
CREATE UNIQUE INDEX "channel_connections_channel_productType_productId_key" ON "channel_connections"("channel", "productType", "productId");

-- CreateIndex
CREATE INDEX "channel_sync_log_connectionId_createdAt_idx" ON "channel_sync_log"("connectionId", "createdAt");

-- CreateIndex
CREATE INDEX "partner_contacts_partnerId_idx" ON "partner_contacts"("partnerId");

-- AddForeignKey
ALTER TABLE "partner_users" ADD CONSTRAINT "partner_users_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_products" ADD CONSTRAINT "partner_products_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_listings" ADD CONSTRAINT "partner_listings_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_rates" ADD CONSTRAINT "partner_rates_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_blocked_dates" ADD CONSTRAINT "partner_blocked_dates_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_documents" ADD CONSTRAINT "partner_documents_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_settlements" ADD CONSTRAINT "partner_settlements_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "settlement_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_members" ADD CONSTRAINT "company_members_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_approvals" ADD CONSTRAINT "booking_approvals_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corporate_invoices" ADD CONSTRAINT "corporate_invoices_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_shares" ADD CONSTRAINT "group_shares_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "group_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_sync_log" ADD CONSTRAINT "channel_sync_log_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "channel_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;


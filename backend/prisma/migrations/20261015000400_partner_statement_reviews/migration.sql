-- CreateTable
CREATE TABLE "partner_statement_reviews" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "note" TEXT,
    "reviewedNetPaise" INTEGER NOT NULL,
    "reviewedItems" INTEGER NOT NULL,
    "reviewedBy" UUID NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_statement_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partner_statement_reviews_partnerId_month_key" ON "partner_statement_reviews"("partnerId", "month");

-- CreateTable
CREATE TABLE "tax_rates" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "sac" TEXT,
    "productType" TEXT,
    "rateBps" INTEGER,
    "tcsHighBps" INTEGER,
    "tcsThresholdPaise" INTEGER,
    "gstin" TEXT,
    "description" TEXT,
    "taxRuleId" UUID,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_rates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tax_rates_kind_effectiveFrom_idx" ON "tax_rates"("kind", "effectiveFrom");

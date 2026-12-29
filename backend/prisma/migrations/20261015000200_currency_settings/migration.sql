-- CreateTable
CREATE TABLE "currency_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "fxMarginBps" INTEGER NOT NULL,
    "staleHours" INTEGER NOT NULL,
    "enabledCurrencies" TEXT[],
    "updatedBy" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "currency_settings_pkey" PRIMARY KEY ("id")
);

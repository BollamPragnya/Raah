-- CreateTable
CREATE TABLE "channel_state" (
    "id" UUID NOT NULL,
    "connectionId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "available" INTEGER,
    "costPaise" INTEGER,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "channel_state_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "channel_state_connectionId_date_key" ON "channel_state"("connectionId", "date");


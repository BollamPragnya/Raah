-- Channel manager: the last sync outcome and the last error, so a failure shows its cause.
ALTER TABLE "channel_connections" ADD COLUMN     "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "lastErrorAt" TIMESTAMP(3),
ADD COLUMN     "lastSyncStatus" TEXT;

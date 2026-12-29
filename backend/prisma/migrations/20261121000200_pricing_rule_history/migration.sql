-- Who changed a price, when, and from what to what.
CREATE TABLE "pricing_rule_revisions" (
    "id" UUID NOT NULL,
    "ruleType" TEXT NOT NULL,
    "ruleId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" UUID,
    "snapshot" JSONB NOT NULL,
    "changed" JSONB,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_rule_revisions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pricing_rule_revisions_ruleType_ruleId_createdAt_idx" ON "pricing_rule_revisions"("ruleType", "ruleId", "createdAt");

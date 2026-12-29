-- B2B agents: tenant, members, wallet ledger, and agent-specific markup (net-rate) rules.
ALTER TABLE "markup_rules" ADD COLUMN "agentId" UUID;
CREATE INDEX "markup_rules_agentId_idx" ON "markup_rules"("agentId");

CREATE TABLE "agents" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "gstin" TEXT,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "balancePaise" INTEGER NOT NULL DEFAULT 0,
    "creditLimitPaise" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "agents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agent_members" (
    "id" UUID NOT NULL,
    "agentId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'AGENT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "agent_members_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "agent_members_userId_key" ON "agent_members"("userId");
CREATE UNIQUE INDEX "agent_members_agentId_userId_key" ON "agent_members"("agentId", "userId");
ALTER TABLE "agent_members" ADD CONSTRAINT "agent_members_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "agent_ledger_entries" (
    "id" UUID NOT NULL,
    "agentId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "reference" TEXT NOT NULL,
    "bookingId" UUID,
    "bookingRef" TEXT,
    "note" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "agent_ledger_entries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "agent_ledger_entries_reference_key" ON "agent_ledger_entries"("reference");
CREATE INDEX "agent_ledger_entries_agentId_createdAt_idx" ON "agent_ledger_entries"("agentId", "createdAt");
CREATE INDEX "agent_ledger_entries_bookingId_idx" ON "agent_ledger_entries"("bookingId");
ALTER TABLE "agent_ledger_entries" ADD CONSTRAINT "agent_ledger_entries_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

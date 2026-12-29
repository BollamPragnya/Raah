-- Social sign-in: remember exchanged ID tokens so a captured token cannot be replayed.
CREATE TABLE "oauth_token_uses" (
    "tokenHash" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_token_uses_pkey" PRIMARY KEY ("tokenHash")
);

CREATE INDEX "oauth_token_uses_expiresAt_idx" ON "oauth_token_uses"("expiresAt");

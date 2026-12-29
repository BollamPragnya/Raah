-- Partner team (K23): invitations to join a partner as MANAGER or VIEWER.
CREATE TABLE "partner_invites" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "invitedBy" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_invites_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "partner_invites_tokenHash_key" ON "partner_invites"("tokenHash");
CREATE INDEX "partner_invites_partnerId_email_idx" ON "partner_invites"("partnerId", "email");

ALTER TABLE "partner_invites" ADD CONSTRAINT "partner_invites_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

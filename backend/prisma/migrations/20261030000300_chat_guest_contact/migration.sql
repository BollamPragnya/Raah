-- Live chat without an account: the visitor gives a name and picks a topic before the chat starts.
ALTER TABLE "conversations" ADD COLUMN "contactName" TEXT, ADD COLUMN "topic" TEXT;

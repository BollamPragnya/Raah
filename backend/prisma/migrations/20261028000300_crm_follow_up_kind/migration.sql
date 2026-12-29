-- CALL: the consultant calls again at followUpAt. CUSTOMER: the customer gets back to us, or the request closes then.
ALTER TABLE "leads" ADD COLUMN "followUpKind" TEXT;

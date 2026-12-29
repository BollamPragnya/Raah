-- Stay rate calendar: closed days; partner rates limited to chosen weekdays.
ALTER TABLE "rate_calendar" ADD COLUMN     "closed" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "partner_rates" ADD COLUMN     "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

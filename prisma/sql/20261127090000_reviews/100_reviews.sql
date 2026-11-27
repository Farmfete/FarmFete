-- Reviews: valid scores; existing reviews keep their own date and get their home.
ALTER TABLE "Review" ADD CONSTRAINT review_rating_range CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "Review" ADD CONSTRAINT review_nps_range CHECK ("nps" IS NULL OR "nps" BETWEEN 0 AND 10);
ALTER TABLE "GuestInfo" ADD CONSTRAINT gi_review_prompt CHECK ("reviewExternalPrompt" IN ('everyone', 'high_scores'));
ALTER TABLE "GuestInfo" ADD CONSTRAINT gi_review_scores CHECK ("reviewLowScore" BETWEEN 1 AND 4 AND "reviewHighScore" BETWEEN 2 AND 5 AND "reviewLowScore" < "reviewHighScore" AND "reviewRequestDelayDays" BETWEEN 0 AND 14);

UPDATE "Review" SET "reviewedAt" = "createdAt";
UPDATE "Review" r SET "unitId" = bu."unitId"
FROM "BookingUnit" bu
WHERE bu."bookingId" = r."bookingId" AND r."unitId" IS NULL;

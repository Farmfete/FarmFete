-- Values typed into Admin > Website Content that end up in public HTML or third-party scripts.
ALTER TABLE "SiteSettings"
  ADD CONSTRAINT site_whatsapp CHECK ("whatsappE164" IS NULL OR "whatsappE164" ~ '^\+[1-9][0-9]{7,14}$'),
  ADD CONSTRAINT site_ga4 CHECK ("ga4MeasurementId" IS NULL OR "ga4MeasurementId" ~ '^G-[A-Z0-9]{4,20}$'),
  ADD CONSTRAINT site_pixel CHECK ("metaPixelId" IS NULL OR "metaPixelId" ~ '^[0-9]{6,20}$'),
  ADD CONSTRAINT site_instagram CHECK ("instagramHandle" IS NULL OR "instagramHandle" ~ '^[A-Za-z0-9._]{1,30}$'),
  ADD CONSTRAINT site_hero_video CHECK ("heroVideoUrl" IS NULL OR "heroVideoUrl" ~ '^(https://|/)'),
  ADD CONSTRAINT site_distance CHECK ("distanceKm" IS NULL OR "distanceKm" BETWEEN 1 AND 5000);

ALTER TABLE "ContentItem"
  ADD CONSTRAINT content_item_link CHECK ("linkUrl" IS NULL OR "linkUrl" ~ '^(https://|/)');

ALTER TABLE "Enquiry"
  ADD CONSTRAINT enquiry_dates CHECK ("checkIn" IS NULL OR "checkOut" IS NULL OR "checkOut" > "checkIn");

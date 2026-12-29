-- Blogs gain the media and SEO fields every other catalogue type already had.
ALTER TABLE "blogs" ADD COLUMN "gallery" JSONB;
ALTER TABLE "blogs" ADD COLUMN "seoTitle" TEXT;
ALTER TABLE "blogs" ADD COLUMN "seoDescription" TEXT;
ALTER TABLE "blogs" ADD COLUMN "featured" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "blogs_status_featured_publishedAt_idx" ON "blogs"("status", "featured", "publishedAt");

-- Staff profile photo (uploaded through the media pipeline, purpose PROFILE_PHOTO).
ALTER TABLE "users" ADD COLUMN "avatarUrl" TEXT;

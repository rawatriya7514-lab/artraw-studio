-- Google sign-in: link a Google account (sub/email/name/avatar) to a user.
-- First Google login creates the row (= sign-up); later logins find it by
-- google_sub, then by verified email.
ALTER TABLE "Users" ADD COLUMN "google_sub" TEXT;
ALTER TABLE "Users" ADD COLUMN "display_name" TEXT;
ALTER TABLE "Users" ADD COLUMN "avatar_url" TEXT;
ALTER TABLE "Users" ADD COLUMN "auth_provider" TEXT NOT NULL DEFAULT 'local';
ALTER TABLE "Users" ADD COLUMN "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX "Users_google_sub_key" ON "Users"("google_sub");

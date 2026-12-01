ALTER TABLE "users"
  RENAME COLUMN "type" TO "profile_type";

ALTER TABLE "users"
  ALTER COLUMN "profile_type" DROP DEFAULT,
  ALTER COLUMN "profile_type" DROP NOT NULL;

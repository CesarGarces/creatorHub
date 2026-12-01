-- AlterTable
ALTER TABLE "UserModelPreferences" ADD COLUMN "favorites" JSONB NOT NULL DEFAULT '{}';

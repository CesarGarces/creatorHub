-- Video model capabilities: NULL = inferred from provider/model at runtime;
-- true/false = admin override.

-- AlterTable
ALTER TABLE "ModelMetadata" ADD COLUMN "supportsImageToVideo" BOOLEAN;
ALTER TABLE "ModelMetadata" ADD COLUMN "supportsTextToVideo" BOOLEAN;

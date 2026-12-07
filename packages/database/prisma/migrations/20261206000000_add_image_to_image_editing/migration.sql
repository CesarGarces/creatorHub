-- Image-to-image editing: model capability overrides + variation lineage.

-- AlterTable: NULL = inferred from provider/model at runtime; true/false = admin override.
ALTER TABLE "ModelMetadata" ADD COLUMN "supportsImageToImage" BOOLEAN;
ALTER TABLE "ModelMetadata" ADD COLUMN "supportsInpainting" BOOLEAN;

-- AlterTable
ALTER TABLE "GeneratedImage" ADD COLUMN "parentImageId" TEXT;

-- CreateIndex
CREATE INDEX "GeneratedImage_parentImageId_idx" ON "GeneratedImage"("parentImageId");

-- AddForeignKey
ALTER TABLE "GeneratedImage" ADD CONSTRAINT "GeneratedImage_parentImageId_fkey" FOREIGN KEY ("parentImageId") REFERENCES "GeneratedImage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

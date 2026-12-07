-- Temporary "hold" staging for iterative image generation: results stay
-- here (not in GeneratedImage / the assets library) until the user saves one.

-- CreateTable
CREATE TABLE "HeldImage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "workflowId" TEXT NOT NULL,
    "parentId" TEXT,
    "bucket" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "negativePrompt" TEXT,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "providerId" TEXT,
    "isProModel" BOOLEAN NOT NULL DEFAULT false,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "credits" INTEGER NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HeldImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HeldImage_userId_workflowId_idx" ON "HeldImage"("userId", "workflowId");

-- CreateIndex
CREATE INDEX "HeldImage_expiresAt_idx" ON "HeldImage"("expiresAt");

-- AddForeignKey
ALTER TABLE "HeldImage" ADD CONSTRAINT "HeldImage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

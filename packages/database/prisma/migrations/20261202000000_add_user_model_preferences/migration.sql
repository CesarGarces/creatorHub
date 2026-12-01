-- CreateTable
CREATE TABLE "UserModelPreferences" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "selections" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserModelPreferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserModelPreferences_userId_key" ON "UserModelPreferences"("userId");

-- AddForeignKey
ALTER TABLE "UserModelPreferences" ADD CONSTRAINT "UserModelPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

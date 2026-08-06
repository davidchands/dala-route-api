-- AlterTable
ALTER TABLE "RouteLeg" ADD COLUMN     "contributorName" TEXT,
ADD COLUMN     "contributorNote" TEXT,
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "RouteLeg_status_idx" ON "RouteLeg"("status");

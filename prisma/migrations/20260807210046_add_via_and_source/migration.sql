-- AlterTable
ALTER TABLE "RouteLeg" ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'user',
ADD COLUMN     "via" TEXT;

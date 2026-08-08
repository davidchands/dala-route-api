-- CreateTable
CREATE TABLE "LineStop" (
    "id" SERIAL NOT NULL,
    "legId" INTEGER NOT NULL,
    "hubId" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "distanceFromStartKm" DOUBLE PRECISION NOT NULL,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "LineStop_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LineStop_legId_idx" ON "LineStop"("legId");

-- CreateIndex
CREATE INDEX "LineStop_hubId_idx" ON "LineStop"("hubId");

-- CreateIndex
CREATE UNIQUE INDEX "LineStop_legId_hubId_key" ON "LineStop"("legId", "hubId");

-- AddForeignKey
ALTER TABLE "LineStop" ADD CONSTRAINT "LineStop_legId_fkey" FOREIGN KEY ("legId") REFERENCES "RouteLeg"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineStop" ADD CONSTRAINT "LineStop_hubId_fkey" FOREIGN KEY ("hubId") REFERENCES "Hub"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

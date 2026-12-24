CREATE TYPE "TaxiShiftType" AS ENUM ('FIRST', 'SECOND', 'FREE');
CREATE TYPE "TaxiShiftStatus" AS ENUM ('PLANNED', 'WORKED', 'ABSENT', 'CANCELLED');

CREATE TABLE "TaxiShiftSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "firstFrom" TEXT NOT NULL DEFAULT '10:00',
    "firstTo" TEXT NOT NULL DEFAULT '22:00',
    "secondFrom" TEXT NOT NULL DEFAULT '22:00',
    "secondTo" TEXT NOT NULL DEFAULT '10:00',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxiShiftSettings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "TaxiShiftSettings" ("id", "firstFrom", "firstTo", "secondFrom", "secondTo", "updatedAt")
VALUES (1, '10:00', '22:00', '22:00', '10:00', CURRENT_TIMESTAMP);

CREATE TABLE "TaxiShift" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "type" "TaxiShiftType" NOT NULL,
    "status" "TaxiShiftStatus" NOT NULL DEFAULT 'PLANNED',
    "vehicleId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxiShift_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TaxiShift_date_type_vehicleId_key" ON "TaxiShift"("date", "type", "vehicleId");
CREATE UNIQUE INDEX "TaxiShift_date_type_driverId_key" ON "TaxiShift"("date", "type", "driverId");
CREATE INDEX "TaxiShift_date_idx" ON "TaxiShift"("date");
CREATE INDEX "TaxiShift_vehicleId_idx" ON "TaxiShift"("vehicleId");
CREATE INDEX "TaxiShift_driverId_idx" ON "TaxiShift"("driverId");
CREATE INDEX "TaxiShift_status_idx" ON "TaxiShift"("status");

ALTER TABLE "TaxiShift"
ADD CONSTRAINT "TaxiShift_vehicleId_fkey"
FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TaxiShift"
ADD CONSTRAINT "TaxiShift_driverId_fkey"
FOREIGN KEY ("driverId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TaxiOrder"
ADD COLUMN "shiftId" TEXT;

CREATE INDEX "TaxiOrder_shiftId_idx" ON "TaxiOrder"("shiftId");

ALTER TABLE "TaxiOrder"
ADD CONSTRAINT "TaxiOrder_shiftId_fkey"
FOREIGN KEY ("shiftId") REFERENCES "TaxiShift"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Vehicle" ADD COLUMN "fleetCarId" TEXT;
CREATE UNIQUE INDEX "Vehicle_fleetCarId_key" ON "Vehicle"("fleetCarId");

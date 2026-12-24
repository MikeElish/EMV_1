ALTER TABLE "FuelReceipt" ADD COLUMN "driverId" TEXT;
ALTER TABLE "FleetFine" ADD COLUMN "driverId" TEXT;
ALTER TABLE "User" ADD COLUMN "fleetDriverId" TEXT;

CREATE INDEX "FuelReceipt_driverId_idx" ON "FuelReceipt"("driverId");
CREATE INDEX "FleetFine_driverId_idx" ON "FleetFine"("driverId");
CREATE UNIQUE INDEX "User_fleetDriverId_key" ON "User"("fleetDriverId");

ALTER TABLE "FuelReceipt"
ADD CONSTRAINT "FuelReceipt_driverId_fkey"
FOREIGN KEY ("driverId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "FleetFine"
ADD CONSTRAINT "FleetFine_driverId_fkey"
FOREIGN KEY ("driverId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

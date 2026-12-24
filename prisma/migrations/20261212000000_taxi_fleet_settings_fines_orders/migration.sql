ALTER TABLE "YandexFleetSettings"
ADD COLUMN "cooperationType" TEXT NOT NULL DEFAULT 'Не указано',
ADD COLUMN "fuelRetentionPercent" INTEGER NOT NULL DEFAULT 50;

CREATE TYPE "FleetFineType" AS ENUM ('INTERNAL', 'EXTERNAL');

CREATE TABLE "FleetFine" (
    "id" TEXT NOT NULL,
    "type" "FleetFineType" NOT NULL,
    "number" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" INTEGER NOT NULL,
    "fileName" TEXT,
    "fileUrl" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FleetFine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FleetFine_date_idx" ON "FleetFine"("date");
CREATE INDEX "FleetFine_type_idx" ON "FleetFine"("type");

CREATE TYPE "TaxiOrderType" AS ENUM ('YANDEX', 'TAXI', 'CARGO', 'INTERNAL');

CREATE TABLE "TaxiOrder" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "type" "TaxiOrderType" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "driverId" TEXT,
    "driverName" TEXT NOT NULL,
    "originAddress" TEXT,
    "destinationAddress" TEXT,
    "customerPhone" TEXT,
    "cargoDescription" TEXT,
    "fleetOrderId" TEXT,
    "fleetOrderUrl" TEXT,
    "mapUrl" TEXT,
    "workStartedAt" TIMESTAMP(3),
    "workFinishedAt" TIMESTAMP(3),
    "orderAmount" INTEGER NOT NULL DEFAULT 0,
    "tipAmount" INTEGER NOT NULL DEFAULT 0,
    "cashAmount" INTEGER NOT NULL DEFAULT 0,
    "cashlessAmount" INTEGER NOT NULL DEFAULT 0,
    "serviceCommission" INTEGER NOT NULL DEFAULT 0,
    "serviceVat" INTEGER NOT NULL DEFAULT 0,
    "parkCommission" INTEGER NOT NULL DEFAULT 0,
    "taxRetention" INTEGER NOT NULL DEFAULT 0,
    "fuelDeduction" INTEGER NOT NULL DEFAULT 0,
    "fineDeduction" INTEGER NOT NULL DEFAULT 0,
    "repairDeduction" INTEGER NOT NULL DEFAULT 0,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxiOrder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TaxiOrder_number_key" ON "TaxiOrder"("number");
CREATE INDEX "TaxiOrder_date_idx" ON "TaxiOrder"("date");
CREATE INDEX "TaxiOrder_driverId_idx" ON "TaxiOrder"("driverId");
CREATE INDEX "TaxiOrder_driverName_idx" ON "TaxiOrder"("driverName");
CREATE INDEX "TaxiOrder_type_idx" ON "TaxiOrder"("type");
CREATE INDEX "TaxiOrder_fleetOrderId_idx" ON "TaxiOrder"("fleetOrderId");

ALTER TABLE "TaxiOrder"
ADD CONSTRAINT "TaxiOrder_driverId_fkey"
FOREIGN KEY ("driverId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

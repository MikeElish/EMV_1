ALTER TABLE "YandexFleetSettings"
DROP COLUMN IF EXISTS "cooperationType",
DROP COLUMN IF EXISTS "fuelRetentionPercent";

CREATE TABLE "TaxiCalculationSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "fuelRetentionPercent" INTEGER NOT NULL DEFAULT 50,
    "taxiServicePercent" DOUBLE PRECISION NOT NULL DEFAULT 20,
    "cargoServicePercent" DOUBLE PRECISION NOT NULL DEFAULT 20.03,
    "serviceVatPercent" DOUBLE PRECISION NOT NULL DEFAULT 4.4,
    "parkOrderPercent" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "parkProfitPercent" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "cooperationType" TEXT NOT NULL DEFAULT 'Не указано',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxiCalculationSettings_pkey" PRIMARY KEY ("id")
);

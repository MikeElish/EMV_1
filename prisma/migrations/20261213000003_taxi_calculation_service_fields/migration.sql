ALTER TABLE "TaxiCalculationSettings"
ADD COLUMN "taxiParkOrderPercent" DOUBLE PRECISION NOT NULL DEFAULT 50,
ADD COLUMN "taxiParkProfitPercent" DOUBLE PRECISION NOT NULL DEFAULT 50,
ADD COLUMN "cargoParkOrderPercent" DOUBLE PRECISION NOT NULL DEFAULT 50,
ADD COLUMN "cargoParkProfitPercent" DOUBLE PRECISION NOT NULL DEFAULT 50;

UPDATE "TaxiCalculationSettings"
SET
  "taxiParkOrderPercent" = COALESCE("parkOrderPercent", 50),
  "taxiParkProfitPercent" = COALESCE("parkProfitPercent", 50),
  "cargoParkOrderPercent" = COALESCE("parkOrderPercent", 50),
  "cargoParkProfitPercent" = COALESCE("parkProfitPercent", 50);

ALTER TABLE "TaxiCalculationSettings"
DROP COLUMN IF EXISTS "parkOrderPercent",
DROP COLUMN IF EXISTS "parkProfitPercent",
DROP COLUMN IF EXISTS "cooperationType";

ALTER TABLE "TaxiCalculationSettings"
ADD COLUMN "firstShiftFrom" TEXT NOT NULL DEFAULT '10:00',
ADD COLUMN "firstShiftTo" TEXT NOT NULL DEFAULT '22:00',
ADD COLUMN "secondShiftFrom" TEXT NOT NULL DEFAULT '22:00',
ADD COLUMN "secondShiftTo" TEXT NOT NULL DEFAULT '10:00';

UPDATE "TaxiCalculationSettings"
SET
  "firstShiftFrom" = COALESCE((SELECT "firstFrom" FROM "TaxiShiftSettings" WHERE "id" = 1), '10:00'),
  "firstShiftTo" = COALESCE((SELECT "firstTo" FROM "TaxiShiftSettings" WHERE "id" = 1), '22:00'),
  "secondShiftFrom" = COALESCE((SELECT "secondFrom" FROM "TaxiShiftSettings" WHERE "id" = 1), '22:00'),
  "secondShiftTo" = COALESCE((SELECT "secondTo" FROM "TaxiShiftSettings" WHERE "id" = 1), '10:00');

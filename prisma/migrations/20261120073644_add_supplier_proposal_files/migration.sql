-- CreateTable
CREATE TABLE "SupplierProposalFile" (
    "id" TEXT NOT NULL,
    "priceRequestId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierProposalFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupplierProposalFile_priceRequestId_idx" ON "SupplierProposalFile"("priceRequestId");

-- AddForeignKey
ALTER TABLE "SupplierProposalFile" ADD CONSTRAINT "SupplierProposalFile_priceRequestId_fkey" FOREIGN KEY ("priceRequestId") REFERENCES "PriceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

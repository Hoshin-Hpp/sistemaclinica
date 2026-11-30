-- CreateTable
CREATE TABLE "PaymentSettings" (
    "clinicId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'NONE',
    "environment" TEXT NOT NULL DEFAULT 'PRODUCTION',
    "apiKeyEnc" TEXT,
    "providerAccount" TEXT,
    "providerStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "providerError" TEXT,
    "providerCheckedAt" TIMESTAMP(3),
    "pixKeyType" TEXT,
    "pixKey" TEXT,
    "pixMerchantName" TEXT,
    "pixMerchantCity" TEXT,
    "acceptedMethods" TEXT[],
    "maxInstallments" INTEGER NOT NULL DEFAULT 1,
    "depositMode" TEXT NOT NULL DEFAULT 'NONE',
    "depositValue" DECIMAL(10,2),
    "depositRefundHours" INTEGER NOT NULL DEFAULT 24,
    "holdMinutes" INTEGER NOT NULL DEFAULT 15,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentSettings_pkey" PRIMARY KEY ("clinicId")
);

-- AddForeignKey
ALTER TABLE "PaymentSettings" ADD CONSTRAINT "PaymentSettings_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

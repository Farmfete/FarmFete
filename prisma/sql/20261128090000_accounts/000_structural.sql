-- AlterEnum
ALTER TYPE "AccountSubtype" ADD VALUE 'GUEST_ADVANCE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "JournalSource" ADD VALUE 'REVENUE_RECOGNITION';
ALTER TYPE "JournalSource" ADD VALUE 'CHANNEL_CLAIM';
ALTER TYPE "JournalSource" ADD VALUE 'CASH_VARIANCE';

-- AlterTable
ALTER TABLE "LegalEntity" ADD COLUMN     "booksLockedThrough" DATE,
ADD COLUMN     "otaCommissionBp" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "channelCommissionPaise" INTEGER;

-- AlterTable
ALTER TABLE "CashCount" ADD COLUMN     "varianceJournalId" UUID;

-- AlterTable
ALTER TABLE "LedgerAccount" ADD COLUMN     "bankLast4" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "systemKey" TEXT;

-- AlterTable
ALTER TABLE "JournalLine" ADD COLUMN     "unitId" UUID;

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "unitId" UUID;

-- AlterTable
ALTER TABLE "BankStatementImport" ADD COLUMN     "fileName" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'bank';

-- AlterTable
ALTER TABLE "BankStatementLine" ADD COLUMN     "ignoredAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_legalEntityId_systemKey_key" ON "LedgerAccount"("legalEntityId", "systemKey");

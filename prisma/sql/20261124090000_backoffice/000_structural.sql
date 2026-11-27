-- AlterEnum
ALTER TYPE "PaymentPlan" ADD VALUE 'ON_ACCOUNT';

-- AlterEnum
ALTER TYPE "JournalSource" ADD VALUE 'DEPOSIT_APPLIED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TaskKind" ADD VALUE 'ROOM_PREP';
ALTER TYPE "TaskKind" ADD VALUE 'ADDON_SETUP';

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "securityDepositPaise" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "assigneeRole" "BaseRole";

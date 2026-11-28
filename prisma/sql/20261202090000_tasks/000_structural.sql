-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "assignedByMembershipId" UUID,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "photoRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "submitNote" TEXT;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_organizationId_assignedByMembershipId_fkey" FOREIGN KEY ("organizationId", "assignedByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

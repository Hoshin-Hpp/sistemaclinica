-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "reminderReply" TEXT,
ADD COLUMN     "reminderSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WhatsAppMessage" ADD COLUMN     "appointmentId" TEXT,
ADD COLUMN     "contextId" TEXT,
ADD COLUMN     "readAt" TIMESTAMP(3),
ADD COLUMN     "userId" TEXT;

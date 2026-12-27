ALTER TYPE "Role" ADD VALUE 'RECEPTIONIST';
ALTER TYPE "AppointmentStatus" ADD VALUE 'Confirmed';
ALTER TYPE "AppointmentStatus" ADD VALUE 'Arrived';
ALTER TYPE "AppointmentStatus" ADD VALUE 'InVisit';
ALTER TYPE "AppointmentStatus" ADD VALUE 'NoShow';

ALTER TABLE "Patient"
  ADD COLUMN "preferredName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "email" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "language" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "contactPreference" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "emergencyName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "emergencyRelationship" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "emergencyPhone" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "clinical" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "Consult" ADD COLUMN "clinicianName" TEXT NOT NULL DEFAULT '';

ALTER TABLE "Appointment"
  ADD COLUMN "providerId" TEXT,
  ADD COLUMN "visitType" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "location" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "room" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "duration" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN "administrativeNote" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "reminderPreference" TEXT NOT NULL DEFAULT 'None',
  ADD COLUMN "reminderStatus" TEXT NOT NULL DEFAULT 'Not sent',
  ADD COLUMN "cancellationReason" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "Appointment_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Appointment_providerId_preferredDate_idx" ON "Appointment"("providerId", "preferredDate");

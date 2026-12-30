-- Prints you said may run past the cutoff.
ALTER TABLE "MachineJob" ADD COLUMN "anyTime" BOOLEAN NOT NULL DEFAULT false;

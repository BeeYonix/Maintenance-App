ALTER TABLE "tickets" ADD COLUMN "target_technician_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];

ALTER TABLE "tickets" ADD COLUMN "responsible_supervisor_id" UUID;
UPDATE "tickets" SET "responsible_supervisor_id" = "raised_by";
ALTER TABLE "tickets" ALTER COLUMN "responsible_supervisor_id" SET NOT NULL;
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_responsible_supervisor_id_fkey" FOREIGN KEY ("responsible_supervisor_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "tickets_organization_id_responsible_supervisor_id_status_idx" ON "tickets"("organization_id", "responsible_supervisor_id", "status");

ALTER TABLE "assets" ADD COLUMN "machine_code" TEXT;
ALTER TABLE "assets" ADD COLUMN "capacity_size" TEXT;
ALTER TABLE "assets" ADD COLUMN "installation_year" INTEGER;
ALTER TABLE "assets" ADD COLUMN "make" TEXT;
ALTER TABLE "assets" ADD COLUMN "operation_details" TEXT;

CREATE UNIQUE INDEX "assets_organization_id_machine_code_key" ON "assets"("organization_id", "machine_code");

CREATE TABLE "asset_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "asset_categories_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "assets"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "qr_code_value" TEXT,
  ADD COLUMN "category_id" UUID;

UPDATE "assets" SET "qr_code_value" = 'maintenance://asset/' || "id"::text WHERE "qr_code_value" IS NULL;
ALTER TABLE "assets" ALTER COLUMN "qr_code_value" SET NOT NULL;

CREATE UNIQUE INDEX "asset_categories_organization_id_code_key" ON "asset_categories"("organization_id", "code");
CREATE INDEX "asset_categories_organization_id_id_idx" ON "asset_categories"("organization_id", "id");
CREATE UNIQUE INDEX "assets_qr_code_value_key" ON "assets"("qr_code_value");

ALTER TABLE "asset_categories" ADD CONSTRAINT "asset_categories_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assets" ADD CONSTRAINT "assets_category_id_fkey"
  FOREIGN KEY ("category_id") REFERENCES "asset_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Preserve assets and ticket history when a site or asset is deleted.
ALTER TABLE "assets" DROP CONSTRAINT "assets_site_id_fkey";
ALTER TABLE "assets" ADD CONSTRAINT "assets_site_id_fkey"
  FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_site_id_fkey";
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_site_id_fkey"
  FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_asset_id_fkey";
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_asset_id_fkey"
  FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "asset_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "asset_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "asset_categories"
  USING (organization_id = NULLIF(current_setting('app.current_org', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_org', true), '')::uuid);

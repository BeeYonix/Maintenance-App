CREATE TABLE "whatsapp_connections" (
  "organization_id" UUID NOT NULL,
  "business_account_id" TEXT NOT NULL,
  "phone_number_id" TEXT NOT NULL,
  "display_phone_number" TEXT NOT NULL,
  "encrypted_token" TEXT NOT NULL,
  "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "whatsapp_connections_pkey" PRIMARY KEY ("organization_id")
);
ALTER TABLE "whatsapp_connections" ADD CONSTRAINT "whatsapp_connections_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "whatsapp_connections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "whatsapp_connections" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "whatsapp_connections" USING (organization_id = NULLIF(current_setting('app.current_org', true), '')::uuid) WITH CHECK (organization_id = NULLIF(current_setting('app.current_org', true), '')::uuid);

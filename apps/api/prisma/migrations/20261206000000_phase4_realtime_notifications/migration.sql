ALTER TABLE "notification_preferences"
  ADD COLUMN "time_zone" TEXT NOT NULL DEFAULT 'UTC',
  ADD CONSTRAINT "notification_preferences_membership_id_fkey"
  FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "tickets" ADD COLUMN "eta_overrun_at" TIMESTAMP(3);

CREATE TABLE "notifications" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "membership_id" UUID NOT NULL,
  "site_id" UUID,
  "ticket_id" UUID,
  "group_key" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "priority" "Priority" NOT NULL DEFAULT 'NORMAL',
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "acknowledged_by_membership_id" UUID,
  "acknowledged_at" TIMESTAMP(3),
  "claimed_by_membership_id" UUID,
  "claimed_at" TIMESTAMP(3),
  "email_fallback_sent_at" TIMESTAMP(3),
  "push_queued_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "notifications_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "notifications_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "notifications_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "notifications_acknowledged_by_membership_id_fkey" FOREIGN KEY ("acknowledged_by_membership_id") REFERENCES "memberships"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "notifications_claimed_by_membership_id_fkey" FOREIGN KEY ("claimed_by_membership_id") REFERENCES "memberships"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "notifications_organization_id_membership_id_group_key_key" ON "notifications"("organization_id", "membership_id", "group_key");
CREATE INDEX "notifications_organization_id_membership_id_created_at_idx" ON "notifications"("organization_id", "membership_id", "created_at");
CREATE INDEX "notifications_organization_id_group_key_idx" ON "notifications"("organization_id", "group_key");

CREATE TABLE "device_tokens" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "membership_id" UUID NOT NULL,
  "expo_push_token" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "device_tokens_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "device_tokens_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "device_tokens_expo_push_token_key" ON "device_tokens"("expo_push_token");
CREATE INDEX "device_tokens_organization_id_membership_id_active_idx" ON "device_tokens"("organization_id", "membership_id", "active");
CREATE UNIQUE INDEX "notification_preferences_org_member_site_key" ON "notification_preferences"("organization_id", "membership_id", COALESCE("site_id", '00000000-0000-0000-0000-000000000000'::uuid));

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['notifications', 'device_tokens'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = NULLIF(current_setting(''app.current_org'', true), '''')::uuid) WITH CHECK (organization_id = NULLIF(current_setting(''app.current_org'', true), '''')::uuid)',
      table_name
    );
  END LOOP;
END $$;

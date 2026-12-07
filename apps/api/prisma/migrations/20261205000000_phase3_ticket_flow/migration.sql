CREATE TYPE "Priority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'CRITICAL');

ALTER TABLE "sites" ADD COLUMN "ticket_counter" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "tickets"
  ADD COLUMN "ticket_no" TEXT,
  ADD COLUMN "raised_by" UUID,
  ADD COLUMN "assigned_to" UUID,
  ADD COLUMN "description" TEXT,
  ADD COLUMN "priority" "Priority" NOT NULL DEFAULT 'NORMAL',
  ADD COLUMN "accept_deadline_at" TIMESTAMP(3),
  ADD COLUMN "accepted_at" TIMESTAMP(3),
  ADD COLUMN "diagnosis" TEXT,
  ADD COLUMN "eta_minutes" INTEGER,
  ADD COLUMN "eta_at" TIMESTAMP(3),
  ADD COLUMN "broken_since" TIMESTAMP(3),
  ADD COLUMN "resolved_at" TIMESTAMP(3),
  ADD COLUMN "closed_at" TIMESTAMP(3),
  ADD COLUMN "is_escalated" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- The Phase 1 ticket table was only a schema stub and had no API that could create rows.
ALTER TABLE "tickets"
  ALTER COLUMN "ticket_no" SET NOT NULL,
  ALTER COLUMN "raised_by" SET NOT NULL,
  ALTER COLUMN "description" SET NOT NULL,
  ALTER COLUMN "accept_deadline_at" SET NOT NULL,
  ALTER COLUMN "broken_since" SET NOT NULL;

CREATE UNIQUE INDEX "tickets_site_id_ticket_no_key" ON "tickets"("site_id", "ticket_no");
CREATE INDEX "tickets_organization_id_status_created_at_idx" ON "tickets"("organization_id", "status", "created_at");
CREATE INDEX "tickets_organization_id_asset_id_status_idx" ON "tickets"("organization_id", "asset_id", "status");

-- Database-level backstop for concurrent ticket creation against one asset.
CREATE UNIQUE INDEX "tickets_one_open_per_asset_idx" ON "tickets"("asset_id") WHERE "status" <> 'CLOSED';

CREATE TABLE "ticket_attachments" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "ticket_id" UUID NOT NULL,
  "storage_key" TEXT NOT NULL,
  "content_type" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ticket_attachments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ticket_events" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "ticket_id" UUID NOT NULL,
  "actor_membership_id" UUID,
  "type" TEXT NOT NULL,
  "from_status" "TicketStatus",
  "to_status" "TicketStatus",
  "details" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ticket_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ticket_comments" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "ticket_id" UUID NOT NULL,
  "author_membership_id" UUID NOT NULL,
  "body" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ticket_comments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ticket_attachments_organization_id_ticket_id_idx" ON "ticket_attachments"("organization_id", "ticket_id");
CREATE INDEX "ticket_events_organization_id_ticket_id_created_at_idx" ON "ticket_events"("organization_id", "ticket_id", "created_at");
CREATE INDEX "ticket_comments_organization_id_ticket_id_created_at_idx" ON "ticket_comments"("organization_id", "ticket_id", "created_at");

ALTER TABLE "tickets" ADD CONSTRAINT "tickets_raised_by_fkey"
  FOREIGN KEY ("raised_by") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_assigned_to_fkey"
  FOREIGN KEY ("assigned_to") REFERENCES "memberships"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ticket_attachments" ADD CONSTRAINT "ticket_attachments_ticket_id_fkey"
  FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_ticket_id_fkey"
  FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_ticket_id_fkey"
  FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_author_membership_id_fkey"
  FOREIGN KEY ("author_membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['ticket_attachments', 'ticket_events', 'ticket_comments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = NULLIF(current_setting(''app.current_org'', true), '''')::uuid) WITH CHECK (organization_id = NULLIF(current_setting(''app.current_org'', true), '''')::uuid)',
      table_name
    );
  END LOOP;
END $$;

CREATE FUNCTION prevent_ticket_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Permit parent-row cascades so approved data deletion can remove the full ticket tree.
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Ticket events are append-only' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER ticket_events_are_append_only
  BEFORE UPDATE OR DELETE ON "ticket_events"
  FOR EACH ROW EXECUTE FUNCTION prevent_ticket_event_mutation();

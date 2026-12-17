ALTER TABLE "invitations" ADD COLUMN "phone" TEXT;
CREATE INDEX "invitations_organization_id_phone_idx" ON "invitations"("organization_id", "phone");

CREATE TABLE "phone_codes" (
  "id" UUID NOT NULL,
  "phone" TEXT NOT NULL,
  "code_hash" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "invitation_id" UUID,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "consumed_at" TIMESTAMP(3),
  "user_id" UUID,
  CONSTRAINT "phone_codes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "phone_codes_phone_purpose_created_at_idx" ON "phone_codes"("phone", "purpose", "created_at");
ALTER TABLE "phone_codes" ADD CONSTRAINT "phone_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

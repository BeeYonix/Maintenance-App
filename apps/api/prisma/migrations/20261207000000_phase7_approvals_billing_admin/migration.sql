ALTER TYPE "ApprovalType" ADD VALUE 'ADD_OWNER';
ALTER TYPE "ApprovalStatus" ADD VALUE 'REVOKED';

ALTER TABLE "organizations"
  ADD COLUMN "billing_contact_email" TEXT;

ALTER TABLE "approval_requests"
  ADD COLUMN "required_votes" INTEGER NOT NULL DEFAULT 1;

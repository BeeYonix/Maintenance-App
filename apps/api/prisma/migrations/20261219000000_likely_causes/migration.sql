ALTER TABLE "organization_settings"
ADD COLUMN "likely_causes" JSONB NOT NULL DEFAULT '["Electrical","Mechanical","Hydraulic","Software","Other"]';

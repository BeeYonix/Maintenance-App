-- Align ticket creation with the factory breakdown workflow: every ticket
-- includes a machine photo unless a site explicitly overrides the setting.
ALTER TABLE organization_settings ALTER COLUMN require_photo SET DEFAULT true;
UPDATE organization_settings SET require_photo = true;

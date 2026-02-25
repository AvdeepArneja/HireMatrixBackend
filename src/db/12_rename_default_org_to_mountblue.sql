-- Rename default organization to MountBlue
UPDATE organizations
SET name = 'MountBlue', slug = 'mountblue', updated_at = now()
WHERE id = '00000000-0000-0000-0000-000000000001';

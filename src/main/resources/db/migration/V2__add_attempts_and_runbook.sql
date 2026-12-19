-- Every fix that was tried for an incident, oldest first, so failed attempts are never lost
ALTER TABLE incidents ADD COLUMN attempts TEXT;

-- The runbook or post-mortem the answer was based on, so we know which runbooks work
ALTER TABLE incidents ADD COLUMN runbook_used VARCHAR(200);

-- Incidents that already had feedback get their first attempt copied in
UPDATE incidents
SET attempts = '- ' || to_char(COALESCE(resolved_at, created_at), 'YYYY-MM-DD') || ': ' || actual_fix
               || '. Result: ' || CASE WHEN fix_worked THEN 'WORKED' ELSE 'DID NOT WORK' END
WHERE actual_fix IS NOT NULL;
ALTER TABLE contribution ADD COLUMN objectKey TEXT;
CREATE INDEX contribution_source_hash ON contribution(sha256)
  WHERE sourceUrl IS NOT NULL AND objectKey IS NOT NULL;

UPDATE contribution AS c
SET status = 'approved'
WHERE status = 'pending' AND reviewer IS NULL AND sourceUrl IS NOT NULL
  AND (
    (owner = 'intelfy:public' AND mime = 'image/png' AND id IN (
      SELECT contributionId FROM reference WHERE kind IN ('thumbnail', 'vfx')
    ))
    OR
    (owner GLOB 'intelfy:effect:[0-9]*' AND mime = 'application/x-roblox-model'
      AND nativeVfx IS NOT NULL AND id IN (
        SELECT modelId FROM reference WHERE kind = 'vfx'
      ))
  );

UPDATE contribution
SET tags = substr(tags, 9), searchable = lower(name || ' ' || substr(tags, 9))
WHERE sourceUrl IS NOT NULL AND tags LIKE 'Intelfy %' AND reviewer IS NULL;

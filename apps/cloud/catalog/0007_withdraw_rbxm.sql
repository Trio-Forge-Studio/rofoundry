UPDATE contribution SET status = 'withdrawn'
WHERE mime = 'application/x-roblox-model' AND status IN ('pending', 'approved');

UPDATE reference SET downloadAfter = 0
WHERE kind = 'vfx' AND contributionId IS NULL AND modelId IS NOT NULL AND downloadAfter IS NULL;

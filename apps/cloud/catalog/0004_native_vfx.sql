ALTER TABLE reference ADD COLUMN modelId TEXT REFERENCES contribution(id);
ALTER TABLE contribution ADD COLUMN nativeVfx TEXT;
UPDATE reference SET downloadAfter = 0 WHERE kind = 'vfx';

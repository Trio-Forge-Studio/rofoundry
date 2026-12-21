ALTER TABLE reference ADD COLUMN downloadAfter INTEGER DEFAULT 0;
ALTER TABLE reference ADD COLUMN contributionId TEXT REFERENCES contribution(id);
CREATE INDEX reference_download ON reference(kind, downloadAfter, url);
ALTER TABLE contribution ADD COLUMN sourceUrl TEXT;

CREATE TABLE contribution (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  kind TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  createdAt TEXT NOT NULL,
  name TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '',
  searchable TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','withdrawn')),
  reviewer TEXT,
  reviewedAt TEXT,
  UNIQUE (owner, sha256)
);
CREATE INDEX contribution_recent ON contribution(status, createdAt DESC, id);
CREATE INDEX contribution_mine ON contribution(owner, createdAt DESC, id);

CREATE TABLE community_activity (
  contributionId TEXT NOT NULL REFERENCES contribution(id),
  account TEXT NOT NULL,
  favorite INTEGER NOT NULL DEFAULT 0,
  reported INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (contributionId, account)
);

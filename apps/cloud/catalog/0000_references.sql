CREATE TABLE reference (
  kind TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  tags TEXT NOT NULL,
  observed INTEGER NOT NULL,
  PRIMARY KEY (kind, url)
);
CREATE TABLE crawl (
  kind TEXT PRIMARY KEY,
  position INTEGER NOT NULL,
  due INTEGER NOT NULL
);

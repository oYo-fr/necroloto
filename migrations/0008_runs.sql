-- When a job last ran (ms since epoch), so a check asked from the Mini App cannot be repeated
-- in a burst.
CREATE TABLE runs (
  name TEXT PRIMARY KEY,
  at   INTEGER NOT NULL
);

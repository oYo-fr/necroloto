-- When the death was recorded (ms since epoch), so the Mini App only shows recent deaths
-- in its death announcement. NULL for deaths recorded before this column existed.
ALTER TABLE people ADD COLUMN death_recorded_at INTEGER;

-- Deaths each member has already seen announced in the Mini App.
CREATE TABLE deaths_seen (
  game_id   INTEGER NOT NULL REFERENCES games (id),
  user_id   INTEGER NOT NULL,
  person_id INTEGER NOT NULL,
  PRIMARY KEY (game_id, user_id, person_id)
);

-- Bets changed in the Mini App, waiting to be told in the group: once the player has not
-- touched their bets for 5 minutes, one message sums up their changes. `old_stake` is the
-- stake before the first change of the series (0 for a new bet).
CREATE TABLE pending_bets (
  game_id    INTEGER NOT NULL REFERENCES games (id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL,
  person_id  INTEGER NOT NULL,
  old_stake  REAL NOT NULL,
  changed_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, user_id, person_id)
);

-- Players who have seen the Mini App's review of a finished game (shown in January).
CREATE TABLE retro_seen (
  game_id INTEGER NOT NULL REFERENCES games (id),
  user_id INTEGER NOT NULL,
  PRIMARY KEY (game_id, user_id)
);

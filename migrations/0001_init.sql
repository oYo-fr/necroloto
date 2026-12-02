-- One game per Telegram group chat and per year.
CREATE TABLE games (
  id         INTEGER PRIMARY KEY,
  chat_id    INTEGER NOT NULL,
  year       INTEGER NOT NULL,
  budget     INTEGER NOT NULL DEFAULT 20,
  chat_title TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (chat_id, year)
);

-- Display names of the Telegram users who bet in a game.
CREATE TABLE players (
  game_id    INTEGER NOT NULL REFERENCES games (id),
  user_id    INTEGER NOT NULL,
  name       TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (game_id, user_id)
);

CREATE TABLE people (
  id          INTEGER PRIMARY KEY,
  game_id     INTEGER NOT NULL REFERENCES games (id),
  name        TEXT NOT NULL,
  birth_date  TEXT NOT NULL,
  death_date  TEXT,
  wiki_url    TEXT,
  wikidata_id TEXT,
  added_by    INTEGER NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX people_game ON people (game_id);
CREATE UNIQUE INDEX people_game_wikidata ON people (game_id, wikidata_id)
  WHERE wikidata_id IS NOT NULL;

-- At most one bet per player and person: betting more raises the stake.
CREATE TABLE bets (
  game_id    INTEGER NOT NULL REFERENCES games (id),
  user_id    INTEGER NOT NULL,
  person_id  INTEGER NOT NULL REFERENCES people (id),
  stake      INTEGER NOT NULL CHECK (stake > 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (game_id, user_id, person_id)
);

-- Cache of Telegram group memberships, so the API does not call getChatMember on every request.
CREATE TABLE chat_members (
  chat_id    INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  checked_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, user_id)
);

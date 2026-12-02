-- First paragraph of the Wikipedia article, fetched when the death is recorded.
ALTER TABLE people ADD COLUMN wiki_intro TEXT;

-- Deaths of people who were not in the game's list, announced by a member from the Mini App.
CREATE TABLE external_deaths (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id      INTEGER NOT NULL REFERENCES games (id),
  name         TEXT NOT NULL,
  birth_date   TEXT,
  death_date   TEXT NOT NULL,
  wiki_url     TEXT NOT NULL,
  wikidata_id  TEXT NOT NULL,
  wiki_intro   TEXT,
  announced_by INTEGER NOT NULL,
  announced_by_name TEXT NOT NULL,
  recorded_at  INTEGER NOT NULL,
  UNIQUE (game_id, wikidata_id)
);

-- External deaths each member has already seen announced in the Mini App.
CREATE TABLE external_deaths_seen (
  game_id  INTEGER NOT NULL REFERENCES games (id),
  user_id  INTEGER NOT NULL,
  death_id INTEGER NOT NULL REFERENCES external_deaths (id),
  PRIMARY KEY (game_id, user_id, death_id)
);

-- One announcement per death and per group, whatever the games the person was in: the
-- bot's message and the Mini App windows are built from it. Who won, who had the person
-- in a later game (`early`) or in an earlier one (`late`) is kept as it was at the death,
-- since a person who died before a game starts is removed from it.
CREATE TABLE death_news (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id           INTEGER NOT NULL,
  wikidata_id       TEXT NOT NULL,
  name              TEXT NOT NULL,
  birth_date        TEXT,
  death_date        TEXT NOT NULL,
  wiki_url          TEXT,
  wiki_intro        TEXT,
  wiki_image        TEXT,
  -- Game of the death's year, where bets pay; NULL if the group had none.
  game_id           INTEGER REFERENCES games (id),
  -- The death happened while that game's bets were still open (gains provisional).
  provisional       INTEGER NOT NULL DEFAULT 0,
  winners_json      TEXT NOT NULL DEFAULT '[]',
  early_json        TEXT NOT NULL DEFAULT '[]',
  late_json         TEXT NOT NULL DEFAULT '[]',
  -- Member who announced it with the candle button; NULL when the bot found it.
  announced_by_name TEXT,
  recorded_at       INTEGER NOT NULL,
  UNIQUE (chat_id, wikidata_id)
);

CREATE TABLE death_news_seen (
  news_id INTEGER NOT NULL REFERENCES death_news (id),
  user_id INTEGER NOT NULL,
  PRIMARY KEY (news_id, user_id)
);

-- Deaths announced so far with the candle button become announcements.
INSERT INTO death_news
  (chat_id, wikidata_id, name, birth_date, death_date, wiki_url, wiki_intro, wiki_image,
   announced_by_name, recorded_at)
SELECT g.chat_id, e.wikidata_id, e.name, e.birth_date, e.death_date, e.wiki_url, e.wiki_intro,
       e.wiki_image, e.announced_by_name, e.recorded_at
FROM external_deaths e JOIN games g ON g.id = e.game_id;
INSERT INTO death_news_seen (news_id, user_id)
SELECT n.id, e.announced_by
FROM external_deaths e JOIN games g ON g.id = e.game_id
JOIN death_news n ON n.chat_id = g.chat_id AND n.wikidata_id = e.wikidata_id;

DROP TABLE external_deaths_seen;
DROP TABLE external_deaths;
DROP TABLE deaths_seen;
ALTER TABLE people DROP COLUMN death_recorded_at;
ALTER TABLE people DROP COLUMN wiki_intro;
ALTER TABLE people DROP COLUMN wiki_image;

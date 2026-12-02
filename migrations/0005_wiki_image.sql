-- Picture of the Wikipedia article (a thumbnail about 800 px wide), for death announcements.
ALTER TABLE people ADD COLUMN wiki_image TEXT;
ALTER TABLE external_deaths ADD COLUMN wiki_image TEXT;

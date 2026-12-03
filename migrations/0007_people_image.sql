-- Main picture of the person's Wikipedia article (a thumbnail URL), for the list's avatars.
-- NULL: not looked up yet (the periodic check fills it in); '': the article has none.
ALTER TABLE people ADD COLUMN wiki_image TEXT;

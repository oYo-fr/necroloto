-- Topic of a forum group where the bot posts its announcements (deaths). No row, or a NULL
-- thread, means the General topic.
CREATE TABLE chat_settings (
  chat_id            INTEGER PRIMARY KEY,
  announce_thread_id INTEGER
);

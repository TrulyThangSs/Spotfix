CREATE TABLE forum_profiles (
  user_id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 48),
  area TEXT NOT NULL DEFAULT '' CHECK (length(area) <= 80),
  tour_done INTEGER NOT NULL DEFAULT 0 CHECK (tour_done IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE forum_posts (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES forum_profiles(user_id),
  request_id TEXT NOT NULL,
  caption TEXT NOT NULL CHECK (length(caption) <= 500),
  category TEXT NOT NULL CHECK (category IN ('pothole', 'streetlight', 'dumping', 'drain', 'other')),
  area TEXT NOT NULL CHECK (length(area) <= 80),
  photo_digest TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'ready', 'deleted')),
  created_at TEXT NOT NULL,
  UNIQUE (owner_id, request_id)
);
--> statement-breakpoint
CREATE INDEX forum_posts_timeline ON forum_posts(created_at DESC, id DESC) WHERE state = 'ready';
--> statement-breakpoint
CREATE INDEX forum_posts_category ON forum_posts(category, created_at DESC, id DESC) WHERE state = 'ready';
--> statement-breakpoint
CREATE INDEX forum_posts_owner ON forum_posts(owner_id, created_at DESC, id DESC) WHERE state = 'ready';
--> statement-breakpoint
CREATE TABLE forum_replies (
  id TEXT PRIMARY KEY NOT NULL,
  post_id TEXT NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES forum_profiles(user_id),
  request_id TEXT NOT NULL,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
  created_at TEXT NOT NULL,
  UNIQUE (owner_id, request_id)
);
--> statement-breakpoint
CREATE INDEX forum_replies_timeline ON forum_replies(post_id, created_at DESC, id DESC);
--> statement-breakpoint
CREATE TABLE forum_saves (
  owner_id TEXT NOT NULL REFERENCES forum_profiles(user_id),
  post_id TEXT NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
  PRIMARY KEY (owner_id, post_id)
);
--> statement-breakpoint
CREATE INDEX forum_saves_post ON forum_saves(post_id);

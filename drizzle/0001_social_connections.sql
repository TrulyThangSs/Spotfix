CREATE TABLE social_oauth (
  viewer TEXT NOT NULL,
  provider TEXT NOT NULL,
  state_hash TEXT NOT NULL,
  verifier TEXT NOT NULL,
  post_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (viewer, provider)
);
--> statement-breakpoint
CREATE TABLE social_connections (
  viewer TEXT NOT NULL,
  provider TEXT NOT NULL,
  token_box TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  refreshable INTEGER NOT NULL,
  refresh_lock INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (viewer, provider)
);
--> statement-breakpoint
CREATE TABLE social_publications (
  id TEXT PRIMARY KEY NOT NULL,
  viewer TEXT NOT NULL,
  provider TEXT NOT NULL,
  post_id TEXT NOT NULL,
  target TEXT NOT NULL,
  request_id TEXT NOT NULL,
  caption_hash TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('ready','preparing','processing','sending','published','failed','uncertain')),
  lease TEXT NOT NULL DEFAULT '',
  updated INTEGER NOT NULL,
  container_id TEXT NOT NULL DEFAULT '',
  receipt_id TEXT NOT NULL DEFAULT '',
  receipt_url TEXT NOT NULL DEFAULT '',
  UNIQUE (viewer, provider, request_id),
  UNIQUE (viewer, provider, post_id, target)
);

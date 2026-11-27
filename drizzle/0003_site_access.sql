CREATE TABLE access_members (
  google_sub TEXT PRIMARY KEY NOT NULL,
  member_id TEXT NOT NULL UNIQUE,
  onboarding_complete INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_complete IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE access_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  host_id TEXT NOT NULL,
  google_sub TEXT REFERENCES access_members(google_sub),
  report_reviewed INTEGER NOT NULL DEFAULT 0 CHECK (report_reviewed IN (0, 1)),
  guest_complete INTEGER NOT NULL DEFAULT 0 CHECK (guest_complete IN (0, 1)),
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX access_sessions_expiry ON access_sessions(expires_at);
--> statement-breakpoint
CREATE TABLE access_login_challenges (
  token_hash TEXT PRIMARY KEY NOT NULL,
  host_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  nonce TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  claim TEXT
);
--> statement-breakpoint
CREATE INDEX access_challenges_expiry ON access_login_challenges(expires_at);
--> statement-breakpoint
CREATE TABLE access_login_config (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
  client_id TEXT NOT NULL
);

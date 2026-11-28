export const DIRECTORY_MIGRATIONS = [`
  CREATE TABLE users (
    id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
    password_salt TEXT NOT NULL, password_hash TEXT NOT NULL
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_expiry ON sessions(expires_at);
  CREATE TABLE login_attempts (
    attempt_key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, window_started_at INTEGER NOT NULL,
    blocked_until INTEGER NOT NULL
  );
  CREATE INDEX login_attempts_window ON login_attempts(window_started_at);
  CREATE TABLE game_projection (
    game_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, invite_hash TEXT UNIQUE, last_notice INTEGER NOT NULL
  );
  CREATE TABLE game_index (
    user_id TEXT NOT NULL REFERENCES users(id), game_id TEXT NOT NULL REFERENCES game_projection(game_id),
    title TEXT NOT NULL, status TEXT NOT NULL, current_seat INTEGER, your_seat INTEGER NOT NULL,
    last_activity INTEGER NOT NULL, PRIMARY KEY (user_id, game_id)
  );
  CREATE INDEX game_index_activity ON game_index(user_id, last_activity DESC);
  CREATE TABLE subscriptions (
    endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), subscription TEXT NOT NULL
  );
  CREATE INDEX subscriptions_owner ON subscriptions(user_id);
`, `
  ALTER TABLE subscriptions ADD COLUMN session_hash TEXT;
  CREATE INDEX subscriptions_session ON subscriptions(session_hash);
`, `
  CREATE TABLE ai_chat_game_usage (
    game_id TEXT PRIMARY KEY, replies INTEGER NOT NULL
  );
  CREATE TABLE ai_chat_daily_usage (
    utc_day TEXT PRIMARY KEY, replies INTEGER NOT NULL
  );
`, `
  ALTER TABLE game_projection ADD COLUMN title TEXT NOT NULL DEFAULT '';
  ALTER TABLE game_projection ADD COLUMN status TEXT NOT NULL DEFAULT 'waiting';
  ALTER TABLE game_projection ADD COLUMN seat_count INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE game_projection ADD COLUMN seat_kinds TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE game_projection ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE game_projection ADD COLUMN last_activity INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE game_projection ADD COLUMN turn INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE game_projection ADD COLUMN replay_cursors TEXT NOT NULL DEFAULT '[]';
  CREATE INDEX game_projection_activity ON game_projection(last_activity DESC, game_id DESC);
  UPDATE game_projection SET
    title = COALESCE((SELECT title FROM game_index WHERE game_index.game_id = game_projection.game_id LIMIT 1), title),
    status = COALESCE((SELECT status FROM game_index WHERE game_index.game_id = game_projection.game_id LIMIT 1), status),
    last_activity = COALESCE((SELECT MAX(last_activity) FROM game_index WHERE game_index.game_id = game_projection.game_id), last_activity),
    created_at = COALESCE((SELECT MIN(last_activity) FROM game_index WHERE game_index.game_id = game_projection.game_id), created_at)
  WHERE created_at = 0;
`];

export const GAME_MIGRATIONS = [`
  CREATE TABLE game (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1), match_json TEXT NOT NULL, published_revision INTEGER NOT NULL
  );
  CREATE TABLE turns (
    turn INTEGER PRIMARY KEY, round INTEGER NOT NULL, seat INTEGER NOT NULL, kind TEXT NOT NULL,
    actions TEXT NOT NULL, seed INTEGER NOT NULL, events TEXT NOT NULL, completed_at INTEGER NOT NULL
  );
  CREATE TABLE snapshots (turn INTEGER PRIMARY KEY, state TEXT NOT NULL);
  CREATE TABLE turn_receipts (
    user_id TEXT NOT NULL, request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, match_json TEXT NOT NULL,
    PRIMARY KEY (user_id, request_id)
  );
`, `
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY, seat INTEGER NOT NULL, user_id TEXT NOT NULL, text TEXT NOT NULL, sent_at INTEGER NOT NULL
  );
  CREATE INDEX messages_user_time ON messages(user_id, sent_at);
`, `
  ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'human';
`, `
  CREATE TABLE member_names (user_id TEXT PRIMARY KEY, display_name TEXT NOT NULL);
  CREATE TABLE replay_cursors (seat INTEGER PRIMARY KEY, turn INTEGER NOT NULL);
`];

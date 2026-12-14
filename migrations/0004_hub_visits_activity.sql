-- Template 1.5: visit counts, an activity log, password resets and support logins from the hub.

-- Page views per day. No cookies and no IP addresses: a visitor is a salted hash that changes daily.
CREATE TABLE page_views (
  day    TEXT PRIMARY KEY,             -- YYYY-MM-DD (UTC)
  views  INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE visitor_days (
  day      TEXT NOT NULL,
  visitor  TEXT NOT NULL,
  PRIMARY KEY (day, visitor)
) WITHOUT ROWID;
CREATE TABLE product_views (
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  day         TEXT NOT NULL,
  views       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, day)
) WITHOUT ROWID;
CREATE INDEX idx_product_views_day ON product_views(day);

-- What happened in the admin, and enquiries. actor: owner | support | visitor | system.
CREATE TABLE activity (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  actor   TEXT NOT NULL,
  action  TEXT NOT NULL,
  detail  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_activity_at ON activity(at);

-- One-time links: kind "reset" sets a new password, kind "support" signs the hub in.
CREATE TABLE login_tokens (
  id          TEXT PRIMARY KEY,         -- SHA-256 of the token in the link
  user_id     INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  created_by  TEXT NOT NULL DEFAULT '',
  expires_at  INTEGER NOT NULL          -- unix seconds
);

-- "Forgot password?" requests waiting for the person who looks after the store.
CREATE TABLE reset_requests (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  email   TEXT NOT NULL DEFAULT '',
  at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  status  TEXT NOT NULL DEFAULT 'open'  -- open | done
);

-- Support sessions carry the hub user's email; owner sessions leave it empty.
ALTER TABLE sessions ADD COLUMN support TEXT NOT NULL DEFAULT '';
ALTER TABLE admin_users ADD COLUMN last_login_at TEXT;

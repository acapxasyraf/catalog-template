-- Sales team (template 1.8): salespeople sign in with role 'sales' and have a team_members row.
-- The feature is switched on per store from the hub (settings key 'features').
ALTER TABLE admin_users ADD COLUMN role TEXT NOT NULL DEFAULT 'owner'; -- owner | sales
ALTER TABLE admin_users ADD COLUMN reset_asked_at TEXT;               -- a salesperson asked the owner for a new password

CREATE TABLE team_members (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER UNIQUE REFERENCES admin_users(id) ON DELETE SET NULL, -- NULL once removed
  name        TEXT NOT NULL,
  email       TEXT NOT NULL DEFAULT '',
  whatsapp    TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL DEFAULT '',
  photo       TEXT NOT NULL DEFAULT '',            -- R2 key
  code        TEXT NOT NULL UNIQUE,                -- personal link: /s/<code>
  active      INTEGER NOT NULL DEFAULT 1,
  perms       TEXT NOT NULL DEFAULT '{}',          -- JSON, see src/lib/team.ts
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Which salesperson brought the buyer; the name is kept when the salesperson is removed.
ALTER TABLE enquiries ADD COLUMN team_member_id INTEGER;
ALTER TABLE enquiries ADD COLUMN team_member_name TEXT NOT NULL DEFAULT '';
CREATE INDEX idx_enquiries_team ON enquiries(team_member_id, created_at);

-- Owner-only listing fields, and who added a listing (a salesperson's start hidden).
ALTER TABLE products ADD COLUMN lowest_cents INTEGER;
ALTER TABLE products ADD COLUMN private_note TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN added_by INTEGER;

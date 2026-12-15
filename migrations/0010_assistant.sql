-- AI assistant through MCP (template 1.12). The OAuth library keeps sign-ins and tokens in KV
-- (binding OAUTH_KV); this table lists each connection so the admin can show and end it without
-- reading KV, and so every tool call can check that the connection is still allowed.
CREATE TABLE assistant_grants (
  id TEXT PRIMARY KEY,                 -- ours, carried in the token's props
  grant_id TEXT NOT NULL DEFAULT '',   -- the OAuth library's grant id (to delete its tokens)
  user_id INTEGER NOT NULL,
  client_id TEXT NOT NULL DEFAULT '',  -- the app's registration: approving it again replaces its connection
  client_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  last_used_at TEXT,                   -- written at most once an hour
  revoked_at TEXT
);
CREATE INDEX idx_assistant_grants_user ON assistant_grants (user_id, revoked_at);

-- Counters for the free-plan limits (registrations per day and per IP hour, tool calls per minute,
-- changes per day), kept in D1 so KV writes stay for the OAuth library. Old windows are cleaned daily.
CREATE TABLE assistant_counts (
  key TEXT NOT NULL,
  window TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window)
);

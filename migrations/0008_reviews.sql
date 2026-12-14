-- Reviews (template 1.9): buyers review the store through one-time links the owner or a salesperson
-- sends (source 'link'), or through an open form if the owner allows it (source 'open').
-- The feature is switched on per store from the hub (settings key 'features'); the owner's choices
-- are in settings key 'reviews'.
CREATE TABLE reviews (
  id INTEGER PRIMARY KEY,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  enquiry_id INTEGER,
  team_member_id INTEGER,
  team_member_name TEXT NOT NULL DEFAULT '',
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  private_note TEXT NOT NULL DEFAULT '',          -- only the owner ever sees this
  source TEXT NOT NULL CHECK (source IN ('link', 'open')),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'shown', 'hidden')),
  seen_at TEXT,                                   -- when the owner first saw it on the Reviews page
  reply TEXT NOT NULL DEFAULT '',
  reply_at TEXT,
  lang TEXT NOT NULL DEFAULT 'en',
  visitor TEXT,                                   -- daily visitor id, open form only (one a day)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX idx_reviews_status ON reviews (status, created_at);
CREATE INDEX idx_reviews_product ON reviews (product_id, status);
CREATE INDEX idx_reviews_team ON reviews (team_member_id, status);

-- One-time review links. id is the SHA-256 of the token in the link; the token itself is not kept.
CREATE TABLE review_links (
  id TEXT PRIMARY KEY,
  product_id INTEGER,
  enquiry_id INTEGER,
  team_member_id INTEGER,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  expires_at INTEGER NOT NULL,                    -- unix seconds
  used_at TEXT,
  cancelled_at TEXT,
  review_id INTEGER
);
CREATE INDEX idx_review_links_enquiry ON review_links (enquiry_id);

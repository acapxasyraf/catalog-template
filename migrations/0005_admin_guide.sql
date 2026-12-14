-- Template 1.6: the admin tour. Owners take it on their first login (support sessions never do).
-- guide_done_at: when the owner finished it; until then every admin page leads back to it.
-- guide_step: where the owner is in the tour, or NULL when no tour is running (also for a replay).
ALTER TABLE admin_users ADD COLUMN guide_done_at TEXT;
ALTER TABLE admin_users ADD COLUMN guide_step INTEGER;

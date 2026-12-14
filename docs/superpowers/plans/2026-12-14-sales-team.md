# Sales Team and Hub Feature Switches Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Template 1.8.0: a hub-switched Sales team feature (salespeople with per-person permissions, personal WhatsApp links, lead attribution) plus the hub's per-store feature switchboard.

**Architecture:** Feature switches live in their own `settings` row (`key = 'features'`), written only by a signed hub call and loaded with the store settings. Salespeople are `admin_users` with `role = 'sales'` and a `team_members` row; one middleware classifies every admin route (allow-list for sales, owner-only by default). Buyer routing is a `rep` cookie read when building contact links and when recording enquiries.

**Tech Stack:** Hono JSX SSR on Cloudflare Workers, D1, R2; Playwright e2e scripts (`scripts/*.cjs`); hub is a separate Hono worker (`/home/user/catalog-hub`).

**Spec:** `docs/superpowers/specs/2026-12-14-sales-team-design.md`

## Global Constraints

- Feature on = `features.team.on && !!env.HUB_SECRET`. Off behaves exactly as the spec's "Switching off" list; nothing is deleted.
- Defaults: `hidden` on, `lowest` off, `notes` off, `leads` `'own'`, `edit` off.
- Lowest price and Private note never reach public HTML, JSON-LD, Markdown, llms.txt, feed, sitemap, FTS, or a salesperson without the permission.
- Personal link cookie: `rep`, 30 days, `SameSite=Lax`, `Path=/`; `?s=` redirects to the clean URL.
- Every new string in English and Malay; `npm run i18n:check` 100%.
- Commits end with the session's Co-Authored-By / Claude-Session trailers; never commit `.dev.vars`, `hub.config.json` or keys.
- `ASSET_VERSION` and `sw.js` `VERSION` bump to 17 / v17; package.json 1.8.0; `LISTINGS_VERSION` unchanged.

## Review Focus

1. A salesperson typing an owner URL directly (`/admin/settings`, `/admin/products/5/delete`, `/admin/products/export.csv`, `POST /admin/products/bulk`) — refused. Pinned in Task 2's test.
2. A salesperson without `lowest`/`notes` viewing page **source** of the stock list or an edit form — values absent, and a crafted POST cannot change them. Pinned in Tasks 4 and 5.
3. A buyer opening `/s/<code>` of a switched-off salesperson or after the feature is switched off — store's own number, no bar, no attribution. Pinned in Task 6.
4. Hub pushes the switch to a store older than 1.8.0 — hub says "Needs template 1.8.0" and keeps the wanted value. Pinned in Task 9.
5. Cap lowered below active count — nobody switched off, adding/reactivating refused with the reason. Pinned in Task 3.

---

### Task 1: Feature switches (store side) and migration

**Files:** Create `migrations/0007_sales_team.sql`, `src/lib/team.ts`. Modify `src/lib/types.ts`, `src/lib/settings.ts`, `src/routes/hub.ts`. Test: `scripts/team.cjs` (new e2e, section "features").

**Interfaces — Produces:**
- `type Features = { team: { on: boolean; max: number | null } }`; `Settings.features: Features` (loaded by `getSettings`, stripped by `saveSettings`).
- `normalizeFeatures(v: unknown): Features`; `teamOn(env: Env, s: Settings): boolean`.
- `type Perms = { hidden: boolean; lowest: boolean; notes: boolean; leads: 'none' | 'own' | 'all'; edit: boolean }`; `DEFAULT_PERMS`; `normalizePerms(v: unknown): Perms`.
- `type Member = { id; userId: number | null; name; whatsapp; phone; photo; code; active: boolean; perms: Perms; email: string }`.
- `POST /api/hub/features` body `{ features, by }` → `{ features }`; `/api/hub/status` adds `features` and `team: { members, active }`.

Migration 0007: `admin_users.role TEXT NOT NULL DEFAULT 'owner'`; `admin_users.reset_asked_at TEXT`; `team_members(id, user_id UNIQUE REFERENCES admin_users ON DELETE SET NULL, name, whatsapp, phone, photo, code UNIQUE, active INTEGER DEFAULT 1, perms TEXT DEFAULT '{}', created_at)`; `enquiries.team_member_id INTEGER`, `enquiries.team_member_name TEXT NOT NULL DEFAULT ''`, index `(team_member_id, created_at)`; `products.lowest_cents INTEGER`, `products.private_note TEXT NOT NULL DEFAULT ''`; `products.added_by INTEGER` (team member who added it).

- [ ] Test: unsigned POST → 401; signed POST `{team:{on:true,max:2}}` → 200 echo; status shows it; activity "feature_on"; garbage values normalise (`max: -3` → null).
- [ ] Implement; run `node scripts/team.cjs` → section passes. Commit.

### Task 2: Roles and the access gate

**Files:** Modify `src/lib/auth.ts` (`currentUser` returns `role`), `src/lib/types.ts` (`AdminUser.role`, `AdminUser.member?: Member`), `src/routes/admin.tsx` (login, forgot, reset, gate middleware).

**Interfaces — Produces:** `SALES_ROUTES: [method, RegExp][]` in `src/lib/team.ts`; `salesAllowed(method, path, perms): boolean`; `c.get('user').member` set for sales users.

Sales allow-list: `GET /admin`, `GET /admin/stock`, `GET /admin/stock/:id`, `GET|POST /admin/account` (password only), `POST /admin/logout`, guide routes, `GET /admin/enquiries` + `POST /admin/enquiries/:id` (leads ≠ none), `GET /admin/products/new|:id` + `POST` same (edit on). Everything else: owner-only.

- [ ] Test: with feature on and a sales user: `/admin/settings`, `/admin/products/export.csv`, `POST /admin/products/bulk`, `POST /admin/products/1/delete`, `/admin/team` → refused (403 page or redirect to `/admin`); feature off → login refused with "Your store's sales team is switched off"; switched-off member → login refused; sales "Forgot password?" records `reset_asked_at` and never notifies the hub; hub `/api/hub/reset-link` with a sales email answers the first owner.
- [ ] Implement; tests pass; existing `scripts/screenshots.cjs` still passes. Commit.

### Task 3: Team page (owner)

**Files:** Create `src/views/admin/team.tsx`, `src/routes/team.tsx` (mounted with `admin.route('/team', team)` after the gate). Modify `src/views/admin/layout.tsx` (Section `'team'`, nav item shown only when `teamOn`), `public/admin.js` (copy/share buttons), `public/admin.css`.

**Interfaces — Consumes:** Task 1 types. **Produces:** `listMembers(db): Promise<Member[]>`, `memberByCode(db, code): Promise<Member | null>`, `uniqueCode(db, name): Promise<string>` in `src/lib/team.ts`; `setPasswordLink(c, userId): Promise<string>` (24 h `login_tokens` kind `'reset'`).

- [ ] Test: add "Ali Rahman" (WhatsApp 0123456789, email) → code `ali-rahman`, link shown with Copy / Send on WhatsApp; set password via link → Ali signs in; edit perms persist; duplicate email refused; cap 2: third add refused with "Your plan allows 2 salespeople"; cap lowered to 1 with 2 active → nobody switched off, reactivating refused; switch off → Ali's sessions gone; remove → account deleted, member row kept as inactive with `user_id` null (past leads keep the name); "asked for a new password" banner after Task 2's forgot.
- [ ] Implement; pass. Commit.

### Task 4: Salesperson admin

**Files:** Create `src/views/admin/sales.tsx` (SalesHome, StockList, StockView). Modify `src/routes/team.tsx` or `admin.tsx` (`/admin` dispatches by role; `/admin/stock`, `/admin/stock/:id`), `src/views/admin/inbox.tsx` + enquiry queries (filter by `team_member_id` when `leads = 'own'`), `src/lib/save.ts` / `saveProduct` (sales field allow-list).

QR code: render server-side as SVG with a small in-repo encoder (`src/lib/qr.ts`, byte mode, ECC M, versions 1–10) — no new dependency.

- [ ] Test: Ali (defaults) sees home with `https://…/s/ali-rahman`, QR svg, "Share on WhatsApp" href `https://wa.me/?text=` containing `/p/<slug>?s=ali-rahman`; stock shows hidden listing with "Not on the site"; HTML contains no lowest price / private note; with `hidden` off the hidden listing is absent and `/admin/stock/<hiddenId>` → 404; with `lowest` on, lowest price shown; leads `own` shows only his, `none` removes Leads nav and `/admin/enquiries` refused; with `edit` on he edits price, a crafted POST with `published=1`, `featured=1`, `lowest_price`, `private_note` changes none of them; a listing he adds is hidden with `added_by` set and visible to him even with `hidden` off.
- [ ] Implement; pass. Commit.

### Task 5: Owner-only listing fields

**Files:** Modify `src/views/admin/pages.tsx` (ProductForm "Only for your team" box), `src/lib/save.ts` (ProductInput `lowestCents`, `privateNote`), `src/lib/csv.ts` (`lowest_price`, `private_note` columns, owner only), `src/lib/products.ts` (public selects unchanged).

- [ ] Test: owner saves lowest 95000 and a note; public page, `.md`, `/llms.txt`, `/feeds/products.xml`, JSON-LD, and search for a word only in the note return none of it; owner CSV export has both columns and re-import keeps them.
- [ ] Implement; pass. Commit.

### Task 6: Personal links and buyer routing

**Files:** Modify `src/routes/site.tsx` (`/s/:code`, `?s=` middleware, `noindex` + canonical), `src/lib/util.ts` (`contactLinks(s, product, rep?)`), `src/views/site/layout.tsx` + `components.tsx` (rep bar), `src/routes/api.ts` + `src/lib/enquiries.ts` (`recordEnquiry(db, who, body, rep?: {id, name} | null)`), `public/sw.js` (HTML network-first confirmed), `public/styles.css`. Privacy wording wherever "no cookies" appears.

**Produces:** `repFor(c): Promise<{ id: number; name: string; whatsapp: string; phone: string; photo: string } | null>` (cookie → active member, feature on; memoised per request) in `src/lib/team.ts`; `Settings.ui.rep` set for views.

- [ ] Test: `/s/ali-rahman` → 302 to `/` with `Set-Cookie: rep=ali-rahman`; listing WhatsApp href uses Ali's number, bar "Your salesperson: Ali Rahman"; tapping WhatsApp records enquiry with Ali; JSON-LD telephone stays the store's; `/p/x?s=ali-rahman` → 302 to `/p/x`; opening another member's link switches; inactive member or feature off → store number, no bar, enquiry unattributed; unknown code ignored.
- [ ] Implement; pass. Commit.

### Task 7: Owner reporting

**Files:** Modify `src/views/admin/inbox.tsx` (Salesperson column + filter `?rep=`), `src/routes/admin.tsx` enquiries routes + CSV (`salesperson` column), `src/views/admin/pages.tsx` Dashboard ("Leads by salesperson, last 7 days" when team on), `src/lib/activity.ts` (`Actor` gains `'sales'`; detail carries the name), hub `src/views.tsx` ACTIONS (`team_added`, `team_off`, `team_removed`, `feature_on`, `feature_off`).

- [ ] Test: owner inbox shows Ali's lead with his name and filter works; CSV has `salesperson`; dashboard card counts; activity shows "Ali Rahman updated …" for his edit.
- [ ] Implement; pass. Commit.

### Task 8: Guide, tour, Malay

**Files:** Modify `src/lib/guide.ts` (article `team` for owners; `salesTourSteps()` — 3 steps: your link, share a listing, your leads; HELP_FOR team/stock), `src/lib/i18n-ms.json`, `src/lib/site-texts.json` (via `npm run i18n:check -- --write`).

- [ ] Test: Ali's first login runs the sales tour (not the owner's); `npm run i18n:check` 100%; Malay pages show no English leftovers on Team, Stock and the rep bar.
- [ ] Implement; pass. Commit.

### Task 9: Hub feature switchboard

**Files (catalog-hub):** `migrations/0003_features.sql` (`sites.features TEXT NOT NULL DEFAULT '{}'`), `src/features.ts` (`FEATURES = [{ key: 'team', label: 'Sales team', since: '1.8.0', hasMax: true }]`), `src/index.tsx` (`POST /sites/:id/features`), `src/sites.ts` (after a status check: when wanted ≠ reported and version ≥ since, push again), `src/views.tsx` (Features panel, "3 of 5 salespeople", "Needs template 1.8.0"), `src/types.ts` (StoreStatus `features`, `team`).

- [ ] Test (`$S/hubflow.cjs` new section): switch on with max 3 → store status reports it, store admin shows Team; switch off → Team gone; a fake old-version status → "Needs template 1.8.0", wanted kept; audit entry written.
- [ ] Implement; pass. Commit (local hub repo).

### Task 10: Release

- [ ] README (Sales team section), CHANGELOG 1.8.0, version bumps, screenshots e2e additions for Team and Stock pages.
- [ ] Full runs: `npx tsc --noEmit`, `npm run i18n:check`, `node scripts/screenshots.cjs`, `node scripts/team.cjs`, `node $S/hubflow.cjs` — all pass.
- [ ] Commit, push main; merge into catalog-demo and store/nazz, push; deploy both (0007 applied remotely); deploy hub (0003 applied); live checks pass. Feature stays off everywhere until switched on from the hub.

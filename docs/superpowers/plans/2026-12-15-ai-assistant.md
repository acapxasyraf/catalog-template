# AI assistant through MCP (template 1.12.0) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An owner (and salespeople the owner allows) connect an AI app (Claude, ChatGPT) to their store at `https://<store>/mcp`, sign in with their store login, and manage listings and read recent views and enquiries through tools, with the store's own permissions and an activity record.

**Architecture:** The store Worker's default export becomes `@cloudflare/workers-oauth-provider`'s `OAuthProvider` (single Worker: authorization server and resource). `/mcp` is its API route, served by the `agents` package's stateless `createMcpHandler` with an `McpServer` built per request for the signed-in person. Everything else goes to the existing Hono app, which adds `/authorize` (sign in + consent). OAuth state lives in a new KV binding `OAUTH_KV`; grants, usage counters and "last used" in D1. A gate in front returns 404 for every assistant path while the hub's `assistant` feature is off or `OAUTH_KV` is missing.

**Tech Stack:** Hono JSX on Workers, D1, KV, `@cloudflare/workers-oauth-provider` 1.4, `agents` (`createMcpHandler`), `@modelcontextprotocol/sdk` (`McpServer`), zod for tool schemas; e2e with Node/Playwright scripts; hub tests with Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-ai-assistant-mcp-design.md` (with "Calls made after the builder check" and "Operator decisions", which bind).

## Global Constraints

- Feature on = `features.assistant.on && !!env.HUB_SECRET && !!env.OAUTH_KV`. Off: `/mcp`, `/authorize`, `/oauth/*`, `/register`, `/.well-known/oauth-*` answer 404; no admin menu item; nothing written.
- Free plan: access token TTL 24 h, refresh 30 days; client registration ≤ 10/day per store and ≤ 3/hour per IP (counted in D1); tool calls ≤ 60/min and changes ≤ 500/day per grant (D1); `last_used_at` written at most hourly per grant.
- A grant is usable only while: feature on; the person is the owner, or a salesperson who is active, has `perms.assistant`, and the team feature is on; the grant row is not revoked. Switching any of these off revokes the person's grants (D1 + `env.OAUTH_PROVIDER.revokeGrant`).
- Support (hub) sessions cannot approve a connection.
- Every change through a tool goes through `saveListing()` (Task 4) — the same function as the admin form — and logs activity `assistant_<tool>` with detail `<title> · <person> · <app>`.
- Salespeople: same limits as the admin (`hidden`, `lowest`, `notes`, `leads`, `edit`); never show/hide/feature/delete; new listings stay hidden; no new categories.
- Product name **Catalogger**: MCP server name `Catalogger: <store name>`; consent page title "Catalogger · <store name>".
- Every new admin text in English and Malay; `npm run i18n:check` 100%.
- Template 1.12.0; `ASSET_VERSION` '21'; `sw.js` 'v21'; migration `0010_assistant.sql`.
- Commits end with the session's Co-Authored-By / Claude-Session trailers.

## Review Focus

1. A token from one store, or for a revoked grant, or for a salesperson switched off since, gets no data.
2. A salesperson without `hidden` never sees a hidden listing in `find_listings`/`get_listing`; without `lowest`/`notes` never gets those fields; with leads `own` sees only their leads in `recent_activity`.
3. `delete_listing` is marked destructive (`annotations.destructiveHint: true`) and refuses for salespeople.
4. Registration spam: the 11th registration in a day and the 4th in an hour from one IP get 429 and write nothing to KV.
5. `update_listing` with only `price` changes only the price (other fields, photos, options, location unchanged).

---

### Task 1: Platform: packages, KV, feature switch, the gate

**Files:** Modify `package.json` (deps), `wrangler.jsonc` (`kv_namespaces: [{ binding: 'OAUTH_KV', id: 'local' }]`), `scripts/deploy.mjs` (create `<worker>-oauth` namespace if missing, write its id), `src/lib/team.ts` (`FEATURE_KEYS` + `assistant`; `Perms.assistant` default false), `src/lib/types.ts` (`Env.OAUTH_KV?`, features), `src/index.tsx` (export `OAuthProvider`; gate), Create `src/lib/assistant.ts` (`assistantOn(env, s)`), `migrations/0010_assistant.sql` (`assistant_grants`, `assistant_counts`), `scripts/assistant.cjs` (e2e, grows each task).

**Interfaces:** `assistantOn(env: Env, s: Settings): boolean`; tables `assistant_grants(id TEXT PRIMARY KEY /* the provider's grant id */, user_id INTEGER NOT NULL, client_name TEXT NOT NULL, created_at TEXT, last_used_at TEXT, revoked_at TEXT)`, `assistant_counts(key TEXT, window TEXT, n INTEGER, PRIMARY KEY (key, window))`; `bump(db, key, window, limit): Promise<boolean>` (false when over).

- [ ] `assistant.cjs` section `gate`: feature off → `/mcp`, `/authorize`, `/.well-known/oauth-authorization-server`, `/register` = 404; hub switches `assistant` on → `/.well-known/oauth-authorization-server` 200 with `registration_endpoint`; `/mcp` without a token = 401 with a `WWW-Authenticate` resource-metadata challenge; existing pages unaffected. Expected FAIL, then PASS. `screenshots.cjs`, `team.cjs`, `reviews.cjs`, `location.cjs`, `provision.cjs` still pass. Commit.

### Task 2: Sign in and consent

**Files:** Create `src/routes/authorize.tsx`, `src/views/admin/consent.tsx`; Modify `src/index.tsx` (registration limits before the provider), `src/routes/admin.tsx` (login `next=` back to `/authorize`).

**Interfaces:** `GET /authorize`: `env.OAUTH_PROVIDER.parseAuthRequest(req)`, client name via `lookupClient`; not signed in → `/admin/login?next=<this url>`; support session → 403 page; salesperson without `perms.assistant` → page "Ask the owner to allow this"; else consent page. `POST /authorize` (same-origin, `allow`/`deny`): `completeAuthorization({ request, userId: String(user.id), scope, props: { userId, role }, metadata: { client } })`, insert `assistant_grants`; deny → redirect with `access_denied`.

- [ ] `assistant.cjs` section `oauth`: register a client (DCR) → 201; authorize with PKCE as the owner through the browser (login, consent "Catalogger · Teak & Tide", Allow) → code → token (access + refresh) → `/mcp` `initialize` 200 with server name `Catalogger: Teak & Tide`; Deny → `error=access_denied`; a support session gets the refusal page; an 11th registration in a day → 429 and no new KV keys (count `OAUTH_KV` keys before/after via `wrangler kv key list --local`). Expected FAIL, then PASS. Commit.

### Task 3: Read tools

**Files:** Create `src/lib/mcp.ts` (`buildServer(env, ctx, person): McpServer`; tools), Modify `src/index.tsx` (API handler: resolve the person from `ctx.props`, re-check grant validity, counters, `last_used_at`).

**Interfaces:** `type Person = { userId: number; role: 'owner' | 'sales'; member: Member | null; grantId: string; client: string }`; tools `store_summary`, `find_listings({ q?, category?, availability?, shown?, minPrice?, maxPrice?, state?, town?, page? })`, `get_listing({ id? , slug? })`. Results: JSON text content with `url` and `adminUrl`.

- [ ] `assistant.cjs` section `read`: owner `find_listings({q:'vase'})` finds them; `get_listing` has price, details, options, location, views/enquiries (30 days), lowest price and private note; a salesperson token (perms: no hidden, no lowest, no notes) — a hidden listing is absent from find and `get_listing` says not found; lowest/notes absent (Review Focus 2); revoke the grant in the admin (Task 6 page not yet — revoke via D1 + provider) → the token gets 401 (Review Focus 1); a token from another store's DB is refused (a token minted against a second local store worker on another port). Expected FAIL, then PASS. Commit.

### Task 4: Change tools

**Files:** Create `src/lib/listing-save.ts` (`saveListing(env, s, person, id | null, patch)`, used by the admin form route and the tools); Modify `src/routes/admin.tsx` (form save calls it), `src/lib/mcp.ts` (tools).

**Interfaces:** `type ListingPatch = Partial<{ title; summary; description; price: string | number | null; wasPrice; category: string; type: KindId; details: Record<string,string>; availability: Availability; location: { state?; town?; address?; mapUrl? }; photos: string[] /* URLs */; show: boolean; featured: boolean }>`; `saveListing` returns `{ id, slug } | { error }`; tools `add_listing`, `update_listing({ id, ...patch })`, `set_availability({ ids, availability })`, `show_or_hide({ ids, show })`, `delete_listing({ id })` (`annotations: { destructiveHint: true }`).

- [ ] `assistant.cjs` section `write`: owner adds "Myvi 2019" price "RM 35,000", category "Kereta" (new) → created hidden, category exists, activity `assistant_add_listing`; `update_listing({id, price: 33000})` changes only the price (Review Focus 5); `set_availability` sold on a listing with options sets every option; `show_or_hide` shows it; `delete_listing` deletes it and its photos; salesperson (edit on): add → hidden, unknown category refused with the list, `show_or_hide`/`delete_listing` refused (Review Focus 3); 501st change in a day → refused. The admin form still saves as before (`screenshots.cjs`). Expected FAIL, then PASS. Commit.

### Task 5: Recent activity

**Files:** Modify `src/lib/mcp.ts` (`recent_activity({ days })`).

- [ ] `assistant.cjs` section `activity`: insert views and enquiries over 10 days → `recent_activity({days: 7})` totals match, most viewed and most asked lists ordered, "viewed but never asked" lists one, latest enquiries newest first; salesperson with leads `own` sees only their enquiries; `days: 400` → clamped to 90. Expected FAIL, then PASS. Commit.

### Task 6: Admin page, Sales team switch, guide, Malay

**Files:** Create `src/routes/assistant.tsx`, `src/views/admin/assistant.tsx`; Modify `src/views/admin/layout.tsx` (menu item), `src/routes/team.tsx` + `src/views/admin/team.tsx` (switch "May connect an AI assistant"), `src/lib/team.ts` (`salesAllowed` + `/admin/assistant`), `src/lib/guide.ts` (article `assistant`), `src/lib/i18n-ms.json`, `src/routes/hub.ts` (status: `assistant: { grants, callsWeek }`; feature switch off revokes grants).

- [ ] `assistant.cjs` section `admin`: page shows the address with Copy and steps; lists the owner's connection (app name, connected, last used) with Disconnect → token refused afterwards; owner sees salespeople's connections; switching a salesperson's permission off revokes theirs; hub switching the feature off revokes all and the menu item goes; Malay page has no English left; guide article only while on. Expected FAIL, then PASS. i18n 100%. Commit.

### Task 7: Hub: feature, KV for hosted stores

**Files (hub):** `src/features.ts` (`assistant`, since 1.12.0, no limit), `src/views.tsx` (summary "N connections · M calls this week"), `src/cf.ts` (`findKv`, `createKv`, `deleteKv`; `uploadWorker` binds `OAUTH_KV` when given), `src/provision.ts` (step `kv` after `bucket`), `src/rollout.ts` (creates the namespace for a hosted store that lacks one), `src/index.tsx` (Delete store removes it), migration `0004_kv.sql` (`sites.kv_id`), tests.

- [ ] Vitest: provisioning creates and binds the KV namespace; a roll-out to a store without one creates and binds it once; Delete store deletes it; feature summary text. Expected FAIL, then PASS. Commit (hub repo).

### Task 8: Release 1.12.0

- [ ] README (AI assistant section; deploy notes for `OAUTH_KV`), CHANGELOG 1.12.0, versions. Full runs: tsc, i18n, `assistant.cjs`, `location.cjs`, `screenshots.cjs`, `team.cjs`, `reviews.cjs`, `provision.cjs`, release test, hub `npm test` + hub flow. Whole-branch review; merge both repos.
- [ ] **Operator stop:** the hub's Cloudflare token needs "Workers KV Storage: Edit" added (Claude can update it through the API, as before, with the operator's yes). Then: deploy the hub, roll 1.12.0 out (demo first), update Nazz's store by hand (its deploy creates the namespace in his account), live checks, and connect a real AI app to the demo as the final check.

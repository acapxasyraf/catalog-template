# AI assistant through MCP: design

Date: 2026-12-15. Status: requested ("implement a feature that uses mcp and ai to automate things
such as update their inventory (update, delete, add), provide update on recent product viewed";
"start the AI assistant"), with the sketch shown in conversation. Template version: 1.12.0.

## Intent

Owners run their store from a phone between customers. Typing into a listing form is slow; telling
an assistant "mark the Civic sold, drop the Vios by RM2,000, add this Myvi" is fast. Owners already
use AI apps (Claude, ChatGPT). MCP lets those apps work on the store directly, with the store's own
login and rules, so the store does not have to run or pay for its own AI.

## Goals

1. An owner connects their AI app to their store once (sign in to the store, approve), and can then:
   - find and read listings;
   - add a listing (with photos from links);
   - change price, details, availability, location, text; show or hide; mark sold;
   - delete a listing;
   - see what was viewed and asked about recently (per listing and overall).
2. Salespeople can connect too when the owner allows it, limited to what the owner allows them in the admin.
3. Every change made through the assistant is recorded as "via AI assistant" in the store's activity.
4. The owner sees connected apps and can disconnect any of them at once.
5. Switched on per store from the hub (like Sales team and Reviews), so it can be part of a plan.

## Non-goals

- An AI chat built into the admin or the buyer site (the store runs no AI model itself).
- Uploading photo files from the AI app (MCP apps pass links; photos come from web addresses).
- A weekly email summary (needs email sending, which arrives with self-serve plan 2; the "recent
  views" tool covers the need meanwhile).
- Settings, appearance, team or review moderation through the assistant (listings and numbers only).

## Anti-goals

- An AI app can do something the person who connected it could not do in the admin.
- A connection keeps working after the owner disconnects it, the person's account is removed or
  switched off, or the feature is switched off.
- A listing is deleted without the AI app having been told the tool is destructive (so it asks).
- Private notes or lowest prices reach someone not allowed to see them.

## Approaches

1. **An MCP server in each store** (picked): `https://<store>/mcp`, OAuth 2.1 sign-in with the store's
   own admin login (Cloudflare's `workers-oauth-provider`), tools running the store's own code.
   Works with any MCP app; permissions are the store's; nothing new to host. Costs a KV namespace per
   store (the OAuth library's storage).
2. **One MCP server on the hub for every store.** One address to remember, but owners have no hub
   accounts yet (self-serve plan 2), and every tool call would cross from hub to store. Later, maybe.
3. **An AI chat inside the admin** (Workers AI or an API key). No setup for the owner, but the store
   pays for every message and the owner cannot use the AI app they already know. Not what was asked.

## The design

### Connecting

- Admin page **AI assistant** (owner and salespeople, when the feature is on): the connection
  address (`https://<store>/mcp`) with a Copy button and short steps for Claude (Settings →
  Connectors → Add custom connector) and ChatGPT (Settings → Connectors / developer mode), in English
  and Malay; the list of this person's connected apps (app name, when connected, last used) with
  **Disconnect**; the owner also sees salespeople's connections and can disconnect them.
- Adding the address in the AI app opens the store's sign-in (the existing admin login, then a
  consent page: "{App} wants to manage your {many} and read your numbers. Allow / Deny"). Tokens are
  short-lived with refresh; the grant is tied to the person.
- Every request re-checks: feature on, person still active (owner, or salesperson switched on with the
  team feature on), grant not revoked. Otherwise the AI app gets "not allowed" and must reconnect.

### Tools

Names and descriptions in English (AI apps read them); results include links to the listing and its
admin page.

| Tool | What it does | Who |
|---|---|---|
| `find_listings` | search by words, category, availability, shown/hidden, price range, place; newest first; 20 a page | all (salespeople: only what they may see) |
| `get_listing` | everything about one listing (by id or slug): price, availability, details, specs, options, location, photos, views and enquiries (30 days); lowest price and private note when allowed | all |
| `add_listing` | title, price, category (by name), type, summary, description, details, availability, location, photos from links; created hidden unless `show: true` (salespeople: always hidden) | owner; salespeople with "edit" |
| `update_listing` | change any of the fields above on one listing; only the fields given change | owner; salespeople with "edit" (not show/hide/feature) |
| `set_availability` | in stock / low / sold / pre-order on one or more listings | owner; salespeople with "edit" |
| `show_or_hide` | show or hide listings on the site | owner |
| `delete_listing` | delete a listing and its photos (marked destructive, so AI apps confirm first) | owner |
| `recent_activity` | views and enquiries over the last N days (1–90): totals, most viewed, most asked about, listings viewed but never asked about, latest enquiries | owner; salespeople see their own leads per their "leads" permission |
| `store_summary` | name, counts (listings shown/hidden/sold), categories, the store's place | all |

- Inputs are validated like the admin forms (same limits, same price parsing "RM 45,000" → 45000).
- Every change goes through the same save functions as the admin (search index, listing refresh,
  location, IndexNow), and is logged as activity `assistant_<action>` with the person and app name.
- Per-connection rate limit: 60 tool calls a minute, 500 changes a day.

### Owner settings and hub

- Hub feature `assistant` (since 1.12.0, no limit), off by default, like Reviews.
- Store status reports connected apps count and tool calls this week.
- Guide article "AI assistant" (EN/MS).

### Platform

- `@cloudflare/workers-oauth-provider` (OAuth 2.1 with PKCE, dynamic client registration) and the
  `agents` package's stateless `createMcpHandler` (Streamable HTTP).
- New KV namespace binding `OAUTH_KV` per store: in `wrangler.jsonc`, the deploy script and docs for
  hand-deployed stores (created if missing), and the hub's provisioning and roll-out (`cf.ts` creates
  and binds it).
- Grants are also listed in D1 (`assistant_grants`: user, app name, created, last used, revoked) so the
  admin page can show and revoke them without scanning KV.

## Calls made after the builder check

- **Salespeople need the owner's permission to connect**: a new per-person switch on the Sales team
  page, "May connect an AI assistant", off by default. Switching it off revokes that person's
  connections at once. Without it, a disconnected salesperson could simply reconnect.
- **Closed when off**: on stores where the feature is off, `/mcp`, the OAuth endpoints and app
  registration answer 404, so nothing is written for stores that do not use it.
- **Free-allowance safe by design** (Cloudflare KV allows about 1,000 writes a day per account on the
  free plan, shared by every store in that account; the OAuth library writes on registration,
  sign-in and each token refresh): access tokens last 24 hours, refresh tokens 30 days; app
  registration is limited to 10 a day per store and 3 an hour per IP address; "last used" is written
  at most once an hour per connection, in D1; rate limits are counted in D1, not KV.
- **Support sessions (from the hub) cannot approve a connection**: the consent page needs the person's
  own login.
- **New category names**: the owner's `add_listing` / `update_listing` creates a category that does
  not exist; a salesperson's call is refused with the list of existing categories.
- **Listings with options**: `set_availability` and a price change apply to the listing and every
  option, as the admin's bulk availability does; `get_listing` lists options with their own prices.
- **Switched off**: when the feature, a salesperson or the team feature is switched off, that
  person's grants are revoked (D1 row and KV tokens), not just refused.
- **Hub**: the hub's API token gains "Workers KV Storage: Edit"; provisioning creates and binds the KV
  namespace; roll-outs add it to stores that lack it; Delete store deletes it. Hand-deployed stores:
  `scripts/deploy.mjs` creates the namespace if missing. A store without the binding keeps working
  with the assistant unavailable (the admin page says why).
- **Saving**: the admin's listing save is split into a function both the form and the tools call, so
  partial updates (only the fields given) use the same rules, search index and refresh.

## Operator decisions (2026-12-15)

- **Stay on Cloudflare's free plan for now**: the free-allowance design above is required, not
  optional (24-hour access tokens, registration limits, D1 for counters, closed when off).
- **Product name: Catalogger.** Where the platform speaks for itself it says Catalogger: the MCP
  server's name (what AI apps show, e.g. "Catalogger: Kereta Aminah"), the consent page ("Catalogger
  · {store}"), the connection steps in the admin. The store's own pages keep the store's name.
- An official domain with email comes before go-live; nothing here depends on it (each store's
  connection address is on its own domain).

## Left to the builder

- Exact tool input schemas and result wording; how photos from links reuse the CSV import's fetcher.
- Token lifetimes (suggested: access 1 hour, refresh 30 days).
- How the admin session and the OAuth consent page share the login.
- Test strategy: MCP calls over HTTP with a test OAuth client (the library's own flow) in the e2e
  script.

## Open items

None yet.

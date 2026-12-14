# Sales team and hub feature switches — design

Template 1.8.0 and hub. Date: 2026-12-14.

## Intent

A store owner who runs a sales team (first case: a used-car showroom with several salesmen) wants:

- the owner adds stock and adds salespeople;
- each salesperson sees the stock they are allowed to see and has a personal link, so buyers they
  bring in reach **their** WhatsApp, and the owner sees which salesperson brought which lead.

The template's operator (who deploys and supports stores from the hub) wants new features like this
**off by default** and switched on per store from the hub, so they can be sold as add-ons. The
switch mechanism is general: the sales team is the first feature on it; later features use the same
switch. Everything stores already have stays on as it is and is not put behind a switch.

## Goals

1. Hub: a per-store feature switchboard. First feature: **Sales team**, with an optional cap on the
   number of salespeople.
2. Store, when Sales team is on:
   - Owner-only **Team** page: add, edit, switch off salespeople; set what each can see and do.
   - Personal links that route a buyer's WhatsApp (and call/SMS) to the salesperson.
   - A salesperson admin: stock list and sharing; optionally their leads; optionally editing.
   - Lead attribution: each enquiry records the salesperson; owner sees leads per salesperson.
   - Two new owner-only listing fields: **Lowest price** and **Private note**.

## Non-goals

- Commission, payroll, targets or sales recording ("sold by").
- Salespeople deleting listings, changing store settings, appearance, texts, SEO, categories,
  import/export, usage, or seeing visit statistics.
- Per-salesperson storefront design or separate domains.
- Feature switches for anything that exists today.
- Self-serve billing (later work); the hub switch is operated by hand for now.

## Anti-goals (a failure even if it works)

- A salesperson seeing anything the owner did not allow: lowest price, private notes, hidden
  listings, other salespeople's leads. Every check is on the server, never only hidden in the page.
- Lowest price or private notes reaching the public site, JSON-LD, llms.txt, Markdown pages, the
  product feed, CSV export to a salesperson, or the search index.
- A store breaking or losing data when the hub is down, or when the feature is switched off.
- A store without a hub (no HUB_SECRET) behaving any differently from today.

## Approaches considered

1. **Hub pushes the switch to the store (chosen).** The hub already makes signed calls to each store
   (support login, reset links). Add a signed `POST /api/hub/features`; the store saves the
   switches in its settings and enforces them itself. Immediate, and works when the hub is down.
2. Store pulls its features from the hub on its 15-minute schedule or at admin login. Up to 15
   minutes delay; when the hub is unreachable the store falls back to a stale answer.
3. A deploy-time variable. Every change needs a redeploy; defeats "switch on from the hub".

The user picked 1 and asked for it to be the general mechanism for new features.

## Design

### Hub

- `sites` gains `features TEXT NOT NULL DEFAULT '{}'`: what the hub wants, e.g.
  `{"team":{"on":true,"max":5}}`.
- Site page: a **Features** panel with one row per known feature (today: Sales team — switch, and
  "Maximum salespeople" number, blank = no limit). Saving calls the store's
  `POST /api/hub/features` with the full object, records an audit entry, and shows the store's
  answer. If the store's template is older than 1.8.0 (or the call fails), the row says
  "Needs template 1.8.0" / the error, and the hub keeps the wanted value to push again on the next
  successful status check when the store's reported features differ.
- The store's `/api/hub/status` reports `features` (what the store has applied) and
  `team: { members, active }`; the hub shows "3 of 5 salespeople" on the site page.
- Feature list lives in one constant in the hub (`FEATURES`), so a new feature is one entry plus the
  store's handling.

### Store: feature switches

- Settings key `features`, normalised to `{ team: { on: boolean, max: number | null } }`, default
  off. Only the signed hub endpoint writes it; owners cannot switch it on themselves.
- `POST /api/hub/features` (signed): validates, saves, logs activity
  (`feature_on` / `feature_off`, by the hub user), answers the applied object.
- Switching **off**: the Team page and its nav item disappear; salespeople cannot log in and their
  sessions are deleted; personal links stop routing (buyers get the store's own number); listing
  fields Lowest price / Private note stay visible to the owner (they are the owner's data); past
  leads keep the salesperson's name. Nothing is deleted. Switching back on restores everything.
- The feature is on only when `features.team.on` **and** the store is connected to the hub
  (`HUB_SECRET` set). If the hub connection is removed, Sales team behaves exactly as switched off
  (above); nothing is deleted, and reconnecting restores it. *(The user's decision: it is a paid
  add-on.)*
- Lowering the cap below the active count: no one is switched off automatically; the owner cannot
  switch anyone on or add anyone until under the cap. The Team page says so.

### Store: people and permissions

- `admin_users` gains `role TEXT NOT NULL DEFAULT 'owner'` (`owner` | `sales`). Existing accounts
  are owners. Hub support login always signs in as the first owner (unchanged).
- New table `team_members` (one row per salesperson):
  `id, user_id (→ admin_users, nullable until they set a password), name, whatsapp, phone, photo
  (R2 key, optional), code (unique, URL-safe, from the name, e.g. "ali"), active, perms (JSON),
  created_at`.
- `perms`, each a tickbox on the Team page, defaults in brackets:
  - `hidden` — see listings hidden from the site [on]
  - `lowest` — see Lowest price [off]
  - `notes` — see Private note [off]
  - `leads` — `none` | `own` | `all` [own]. `none` removes the Leads page, its routes and the
    home-page lead counts (server-side). *(Builder-check call.)*
  - `edit` — add and edit listings [off]. When on, they can change a listing's content, details,
    price, availability and photos. They never: change Lowest price or Private note unless they
    can see them; show/hide a listing or feature it (those stay the owner's); duplicate, delete,
    bulk-change or import. A listing a salesperson adds starts **hidden**, marked "Added by Ali —
    waiting for you", until the owner shows it; they can always see listings they added, even
    without `hidden`. *(Builder-check call.)*
- Adding a salesperson: name, WhatsApp number (phone optional, defaults to the WhatsApp number),
  login email, optional photo, tickboxes. The store creates the account without a password and
  shows a **set-password link** (24 h, reusing `login_tokens` kind `reset`) with "Copy" and
  "Send on WhatsApp" buttons. "New link" re-issues it. The owner can edit, switch off (deletes
  sessions; account kept) and remove (account deleted; past leads keep the name, stored on the
  enquiry).
- Every admin route is classified owner-only or allowed-for-sales in one place (an allow-list of
  sales routes; everything else is owner-only, so a new route is safe by default). A salesperson
  hitting an owner-only route gets 403/redirect to their home.
- Forgotten passwords: a salesperson's "Forgot password?" goes to the **owner**, not the hub
  operator: the forgot page, for a sales account, records the request and the owner's Team page
  shows "Ali asked for a new password" with the New link button. The hub's `reset-link` only ever
  issues links for owner accounts. `/reset` and login refuse a salesperson while the feature is
  off or they are switched off. *(Builder-check call.)*
- First-login guide: salespeople get a short tour of their own (their link, sharing, leads) instead
  of the owner's; same mandatory-once rule.

### Store: what a salesperson sees

- **Home (`/admin`)**: their personal link (copy / share on WhatsApp / QR code), counts of their
  leads this week, and the stock list.
- **Stock**: search and category filter like the owner's list; columns photo, title, price, status,
  plus "Not on the site" badge for hidden ones (only if `hidden`), Lowest price (only if `lowest`).
  Each row: **Share on WhatsApp** (opens WhatsApp with the listing title, price and the listing URL
  carrying their code), **Copy link**, and View (public page; for hidden listings a read-only admin
  view, since the public page 404s). Edit button only if `edit`.
- **Leads**: the enquiry inbox filtered to their own leads (or all, with a salesperson column, if
  `all`); they can mark handled and add notes on leads they can see.
- **Account**: change password, language. No support-access switch.
- Nav shows only these items.

### Store: owner additions

- Listing form: **Lowest price** (money, optional) and **Private note** (text) in an "Only for your
  team" box, shown only when the feature is on or when either already has a value. Never rendered
  in public views; not in FTS, JSON-LD, Markdown, llms.txt, feed, sitemap. CSV export includes
  them for the owner only (columns `lowest_price`, `private_note`); import reads them.
- Inbox and dashboard: a Salesperson column/filter; dashboard card "Leads by salesperson (7 days)".
  CSV export gains a `salesperson` column.
- Activity log: salesperson added / switched off / removed; listing edits by a salesperson are
  logged with their name.

### Store: personal links and routing

- Link forms: `/s/<code>` (goes to the home page) and any page with `?s=<code>` (shared listing
  links use `/p/<slug>?s=<code>`). Unknown or inactive code: ignored.
- A valid code sets a first-party cookie `rep=<code>` (30 days, Lax, not HttpOnly-sensitive) and
  redirects to the same URL without `?s=` (so canonical/shared URLs stay clean, and search engines
  never index `?s=` variants; pages with `?s=` also send `noindex`/canonical to the clean URL).
  Last link wins: a buyer who opens another salesperson's link switches to them.
- While the cookie names an active salesperson and the feature is on: `contactLinks()` uses their
  WhatsApp and phone (email stays the store's), the message is unchanged, and pages show a small
  "Your salesperson: Ali" bar with photo and a WhatsApp button. JSON-LD and llms.txt always keep
  the store's own contact details.
- The enquiry beacon sends nothing new; the server reads the `rep` cookie in `/api/enquiry` and
  stores `team_member_id` and `team_member_name` on the enquiry.
- Pages are not cached at the edge today; the service worker must not serve one buyer's routed
  page to another (it is per-device, so this is about not caching HTML across the cookie change:
  HTML stays network-first).
- The site's privacy wording (if it says "no cookies") is updated: one cookie, only when the visitor
  arrives through a salesperson's link, to send their messages to that salesperson.

### Data changes (migration 0007)

- `admin_users.role`; `team_members`; `enquiries.team_member_id INTEGER`,
  `enquiries.team_member_name TEXT NOT NULL DEFAULT ''`, index on (team_member_id, created_at);
  `products.lowest_cents INTEGER`, `products.private_note TEXT NOT NULL DEFAULT ''`.
- Hub migration: `sites.features`.

### Language

All new store text in English and Malay (i18n check stays at 100%); guide articles for Team (owner)
and for salespeople.

### Testing

- e2e (store): enable the feature through a signed hub call; add a salesperson with default perms;
  set the password from the link; as the salesperson: only allowed nav, owner routes refused,
  hidden listing visible with badge, lowest price and note absent in page and HTML; flip perms and
  re-check; personal link routes WhatsApp to their number and the lead is attributed; owner sees it
  per salesperson; cap enforced; switching off blocks login and restores store routing; public
  JSON-LD/llms/feed/Markdown never contain lowest price or notes.
- Hub flow: Features panel saves and pushes; old-template store shows "Needs template 1.8.0".

## Left to the builder

- Exact page layouts and wording (follow existing admin patterns, mobile-first: salespeople will
  use phones).
- Code generation and collisions for `code`; QR code rendering approach (no new heavy dependency).
- How the hub retries a pending feature push.
- Whether the read-only admin view of a hidden listing reuses the public product view.

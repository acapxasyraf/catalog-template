# Reviews and feedback — design

Template 1.9.0. Second feature on the hub's feature switchboard (after Sales team, 1.8.0).

## Intent

Buyers of a store like Nazz's (used cars) decide partly on trust. What earlier buyers say about the
store is the strongest trust signal a small seller has. The owner wants to collect that from real
buyers, read it first, show the good ones on the site, and hear private feedback (including how a
salesperson did) that is never public.

The hub operator switches the feature on per store; once it is on, the owner decides how it
behaves.

## Goals

- Collect reviews only from people the store actually dealt with, by default.
- Every review reaches the owner first; the owner decides what buyers see.
- Owner-side settings: show on the site, publish automatically or after approval, show the average,
  allow an open review form.
- A private note from the buyer that only the owner reads.
- Reviews name the listing and the salesperson they came through, when known.
- The hub switches it on and off and sees a summary.

## Non-goals

- Buyer accounts, buyer logins, editing a review after sending it.
- Photos in reviews.
- Importing Google or Facebook reviews.
- Star ratings in search results (Google ignores a business's own ratings of itself on its own site;
  marking them up risks a manual action). No `Review` / `AggregateRating` structured data in 1.9.
- Emailing or messaging buyers automatically. The store has no buyer contact details; links are
  sent by hand on WhatsApp.

## Anti-goals (a failure even if it works)

- Anyone on the internet can post a review that shows up on the site unseen.
- A private note ever reaches a buyer, a crawler or a salesperson.
- Reviews on a store where the hub has not switched the feature on.
- A competitor can flood the owner's list with junk through an open form.

## Approaches considered

1. **Review links (chosen).** The owner or salesperson sends a one-time link after a sale. Only
   people the store dealt with can review; no accounts needed. Costs the seller a tap per buyer.
2. **Open form on the site.** Easiest for buyers, but anyone can post, so every review needs
   moderation and the site cannot say they are from buyers. Kept as an owner option, off by default,
   with reviews marked "unverified" and never auto-published.
3. **Reviews tied to enquiries automatically.** Enquiries are contact-button taps with no buyer
   identity, so there is nothing to tie a review to without asking the buyer anyway. Rejected.

The user chose 1 with 2 as an option.

## Design

### Hub

- `FEATURES` gains `{ key: 'reviews', label: 'Reviews', since: '1.9.0', hasMax: false }` with help
  text. No limit field.
- The store's status gains `reviews: { total, shown, average, waiting }` (average over all received
  reviews; waiting = reviews with status `waiting`). The panel shows "N reviews · M shown · average
  4.6 · K waiting".
- Activity labels: `review_received`, `review_shown`, `review_hidden`, `review_replied`,
  `review_deleted`, `review_link`, `reviews_settings`.

### Store: switch

- `features.reviews = { on, max: null }`, normalised like `team`. `reviewsOn(env, s)` =
  `HUB_SECRET` set and `features.reviews.on`.
- `POST /api/hub/features` logs `feature_on` / `feature_off` with detail `reviews · by` per feature
  that changed (generalise the current team-only logging).
- Off: the admin menu item, the public sections, `/reviews` and `/r/<token>` disappear (404 for
  `/reviews` and `/r/…`, redirect to `/admin` for `/admin/reviews`). Nothing is deleted; switching
  back on brings everything back as it was.

### Store: owner settings (on the Reviews page)

Saved under settings key `reviews`:

| Setting | Default | Meaning |
|---|---|---|
| `show` | on | Published reviews appear on the site |
| `auto` | off | Reviews from links are published straight away (open-form reviews never are) |
| `average` | on | Show the star average and count next to the reviews |
| `open` | off | A "Write a review" form on the public reviews page, marked unverified. Needs `show` on: with `show` off, `/reviews` and the form are gone |

*(Builder's call)* Averages: the public one and the salesperson's are over **shown** reviews
(including unverified ones the owner chose to show). The owner's Reviews page and the hub show the
average over **all** received reviews, next to the shown one.

### Store: asking for a review

- **Ask for a review** button on each enquiry in the inbox, on each listing's edit page, and a
  general one on the Reviews page (with an optional listing picker).
- It creates a one-time link `/r/<token>` (token stored hashed, valid 60 days), tied to the listing,
  the enquiry and the salesperson when known, and shows it with Copy and **Send on WhatsApp**
  (`wa.me/?text=` with a short message in the admin's language: "Thank you for buying from {store}!
  Would you tell us how it went? {link}").
- Salespeople (Sales team on) can ask too, from their Leads and Stock; the link is credited to them.
  No new permission.
- Each link creation logs `review_link`.
- *(Builder's call)* The token is stored hashed, so an unused link cannot be shown again. The
  unused-links list offers **New link** (a new token, the old one cancelled) and **Cancel** instead
  of Copy, like the 1.8 password links. Asking again for the same enquiry also cancels its earlier
  unused link.

### Buyer: the review page `/r/<token>`

- *(Builder's call)* A shown review names the salesperson ("Served by Ali") only while that
  salesperson is active and Sales team is on; otherwise the name is left out (it stays in the
  admin).
- `noindex`, in the site's language with the BM/EN switch, store branding.
- Shows the store name, and the listing (photo and title) and salesperson (name and photo) if the
  link has them.
- Fields: stars 1–5 (required), comment (optional, up to 1,000 characters), name as it should
  appear (required, up to 60), private note "Only {store} sees this" (optional, up to 1,000).
- After sending: a thank-you page. If it was published straight away, a link to see it.
- Used or expired link: a polite page saying so, with a link to the store.
- One review per link.

### Buyer: open form (only when the owner allows it)

- "Write a review" on `/reviews`, same fields, no listing or salesperson.
- Protection: hidden honeypot field, one review per visitor hash per day, bots (the existing `BOT`
  regex) refused, and a hard cap of 20 open reviews per day per store.
- Always waits for approval; shown with an "Unverified" label when published.

### Owner: Reviews page (`/admin/reviews`)

- Menu item **Reviews** (owner only) with a count of unseen reviews (no `seen_at`), like the inbox's unread count.
- Top: the settings table above, and the overall average and counts.
- Filters: New, Shown, Hidden, Links not used yet.
- Each review: stars, name, comment, private note (highlighted as private), listing, salesperson,
  "from a link" or "unverified", date. Actions: Show on site / Hide, Reply (one public reply, shown
  under the review as "Reply from {store}", editable), Delete (with confirm).
- *(Builder's call)* "New" means **waiting for a decision** (`status = waiting`), not unread. Read
  state is a separate `seen_at`: opening the page sets it, and the menu count is reviews with no
  `seen_at`, so an auto-published review still counts once. The hub's `waiting` is reviews with
  status `waiting`.
- Unused links listed with their listing/salesperson, age, Copy, and Cancel.

### Salesperson view

- Overview gets "Your reviews": their average and the latest 3 that are shown on the site (never the
  private note, never hidden or waiting ones; their average is over shown reviews only, so it says
  nothing about what the owner hid). No access to `/admin/reviews`.

### Public site

- `/reviews`: average and count (if `average`), published reviews newest first, 20 per page, owner
  replies, "Unverified" labels, "Write a review" if `open`. In the menu/footer only when there is
  at least one shown review or the open form is on.
- Home: a **Reviews** section (latest 3 shown reviews and the average, link to all), added to the
  Appearance section order like the others, on by default, hidden when empty.
- About page: average and count with a link to `/reviews`.
- Listing page: that listing's shown reviews under the questions, if any.
- Sitemap includes `/reviews` when it has reviews. No structured data (see Non-goals).
- Reviews are user text: escaped everywhere, never rendered as HTML, links not made clickable.

### Data (migration 0008)

- `reviews`: id, product_id (null; `ON DELETE SET NULL`), enquiry_id (null), team_member_id (null),
  team_member_name, rating 1–5, body, name, private_note, source (`link` | `open`), status
  (`waiting` | `shown` | `hidden`), seen_at, reply, reply_at, lang, visitor (hash, open form only),
  created_at.
- `review_links`: id (token hash), product_id, enquiry_id, team_member_id, created_by (user id),
  created_at, expires_at, used_at, cancelled_at, review_id.
- Settings key `reviews`; `features.reviews`.

### Language

Every new text in English and Malay (`npm run i18n:check` at 100%). Guide: a **Reviews** article for
owners; the salesperson link article mentions asking for reviews.

### Testing

New `scripts/reviews.cjs` on a fresh reset: feature off hides everything; hub switches it on; owner
makes a link; buyer reviews through it (with private note); review waits; owner shows, replies,
hides; auto-publish; used and expired links; open form off by default, on with honeypot and daily
limit, never auto-published, marked unverified; private note never in any public page, the
salesperson view or sitemap; salesperson link credits them; home section, `/reviews`, listing page;
feature off again hides it all and keeps the data. Hub flow gains a Reviews step. The existing
`screenshots.cjs` and `team.cjs` keep passing.

## Left to the builder

Exact layout and styling of the review cards and the star input (accessible radios), the
wording of help texts, pagination details, and how the settings table is laid out on the Reviews
page.

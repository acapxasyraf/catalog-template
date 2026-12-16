# Changelog

Template releases. Stores see their version on the admin Account page.

## 1.13.0

- Plans (self-serve part 2): the hub sets a store's plan with a signed call (`POST /api/hub/plan`:
  `managed`, `trial` with its end date, or `active`), and the status reports it back. Stores you run
  yourself stay `managed` and see nothing new.
- On a trial, the owner sees “N days left in your free trial” on every admin page (English and
  Malay); salespeople do not. Nothing is locked by it yet: that arrives with billing.

## 1.12.0

- AI assistant: owners (and salespeople they allow) connect Claude, ChatGPT or another AI app to the
  store at `/mcp` and manage listings by asking it: find, read, add (photos from links), change,
  set availability, show or hide, delete, and recent views and enquiries. Sign-in is the store's own
  login with an approval page; the app can do only what that person can do in the admin.
- Switched on per store from the hub (feature `assistant`); closed (404, nothing written) while off.
  Switching it, Sales team, or a salesperson's permission off ends their connections at once.
- Admin: an **AI assistant** page (connection address, steps, connected apps, Disconnect), a
  **May connect an AI assistant** switch per salesperson, and a guide article, in English and Malay.
- The admin form, CSV import and the assistant share one listing save (`src/lib/listing-save.ts`).
- Needs a KV namespace bound as `OAUTH_KV`: `npm run deploy` creates `<worker>-oauth`; the hub makes
  one for the stores it hosts. Database migration `0010` adds `assistant_grants` and
  `assistant_counts`.

## 1.11.0

- Listing location: every listing can say where it is: state (Malaysia's states and federal
  territories, English and Malay names), town, an optional street address and an optional map link.
  A listing without one shows the store's own place (Search & AI city and state), so one-shop stores
  do nothing.
- Buyers see "📍 Town, State" with Open in Maps on the listing page. When the store's listings are in
  more than one place, cards show the town and the list has State and Town filters with counts.
  Search finds listings by town or state, in English or Malay ("pulau pinang").
- Owners: a Location box on the listing form (towns already used are suggested; "Same as the store"
  plus a town takes the store's state), Set location… in bulk, and CSV columns `state`, `town`,
  `address`, `map_link`. Map links must start with https://.
- Search engines and AI assistants: offers.availableAtOrFrom (a Place, or the store for listings at
  the store), areaServed for services, a Location line in Markdown pages and towns in llms.txt.
- Property's old free-text Location detail is converted once into state, town and street address,
  and removed from the details. Old CSV files with a "Location"/"Lokasi"/"Alamat" detail line do the
  same.
- Database migration `0009` adds the location columns and puts places in the search index.

## 1.10.0

- Self-serve hosting: the hub can create a store itself. `POST /api/hub/owner` sets up the owner
  (who then sets a password through a one-time link), the store's name, language and WhatsApp, and
  starter categories, a look and item words for its type of listings. `POST /api/hub/daily` runs
  the daily jobs for stores the hub hosts (they have no cron of their own).
- Releases: `node scripts/release.mjs` builds the store as one manifest (Worker, static files,
  migrations); a version tag uploads it to the hub (`.github/workflows/release.yml`), which rolls it
  out to the stores it hosts, demo first.

## 1.9.1

- Review links: the link is claimed first, then the review saved (and the link handed back if saving
  fails), so a link sent twice at once still makes one review.
- Open review form: both limits (one per visitor a day, 20 per store a day) are checked in the same
  step that saves, so posts arriving together cannot go past them, and the day now starts at
  midnight Malaysia time instead of 08:00.
- Averages show half stars (4.5 shows four and a half). The owner's Reviews page says “1 review”.
- Links not used yet are paged 20 at a time with the full count, and links used, cancelled or
  expired more than 30 days ago are cleared when a new link is made.
- A salesperson's “Your reviews” panel is hidden while the owner has “Show reviews on the site” off.
- The service worker no longer keeps pages marked `no-store`, such as one-time review links.

## 1.9.0

- Reviews, switched on per store from the hub (off until then). The owner asks a buyer for a review
  from an enquiry, a listing or the new Reviews page: a one-time link (60 days) to send on
  WhatsApp. The buyer gives stars, a comment, the name to show and an optional private note for
  the owner.
- Reviews page: Waiting, On the site, Hidden and unused links; show, hide, reply in public, delete;
  a count of new reviews in the menu. Settings: show reviews on the site, show reviews from links
  straight away, show the average, and an optional open form (“Unverified”, always moderated,
  limited per visitor and per day).
- On the site: `/reviews`, a Reviews section on the home page (in Appearance), the average on the
  About page, a link in the footer, and reviews under the listing they are about.
- With Sales team on: links from a salesperson's lead credit them, shown reviews say “Served by …”,
  and salespeople see their own reviews on their Overview.
- Guide: Reviews article. Malay for every new text; leads are now “prospek” throughout the Malay
  guide.
- Hub: the status reports review counts; feature changes log each feature by name.
- Database migration `0008` adds reviews and review links.

## 1.8.0

- Sales team, switched on per store from the hub (off until then, with an optional limit on how
  many salespeople). The owner adds salespeople on the new Sales team page and chooses what each
  can see and do: hidden listings, the lowest price, private notes, leads (none, their own, or
  everyone's) and adding and editing listings. Each gets a one-time password link to send on
  WhatsApp.
- Salesperson admin: Overview with their personal link (WhatsApp share, copy, QR code) and latest
  leads, Stock with share buttons, Leads, Account and Guide, and a short tour of their own. Listings
  they add stay hidden until the owner shows them; they cannot show, hide, feature, duplicate or
  delete.
- Personal links (`/s/<code>` or `?s=<code>`): for 30 days the buyer sees “Your salesperson: …” and
  the WhatsApp, call and SMS buttons go to that salesperson. Enquiries record who brought the buyer.
- Overview: leads by salesperson over 30 days. Enquiries: filter by salesperson, “via …” on each
  lead, and a Salesperson column in the CSV. Products: “Added by …” on listings a salesperson added.
- Listings get two owner-only fields, lowest price and private note (also CSV columns
  `lowest_price` and `private_note`).
- Guide: Sales team article for owners; link and leads articles for salespeople.
- Hub: new signed `POST /api/hub/features`; the status reports features and team size.
- Database migration `0007` adds roles, the team, salesperson on enquiries and the owner-only
  listing fields.

## 1.7.1

- Search & AI: the warning about Cloudflare's own robots.txt now appears whenever Cloudflare adds its
  lines in front of the store's (it looked for wording Cloudflare doesn't always use).

## 1.7.0

- Listing types: cars and vehicles, electronics, fashion, food, property, services, rentals and
  general products. Each category has a type (and each listing can have its own); the type decides
  the detail fields in the listing form (make, year, mileage and transmission for a car; processor,
  RAM and storage for a laptop; bedrooms and tenure for property), with suggestions that also
  recognise other wordings. Stores pick their usual type in Store settings → What you sell; it is set
  from the word for their items (cars → vehicles).
- Listing pages show key facts at the top and the details in Specifications, “per day”, “per month”
  or “from” next to the price where the type has it, and a Questions and answers section. Cards show
  the key facts too.
- Category pages: an introduction (written in Admin → Categories) and filters by the type's details
  (make, year, transmission, fuel; brand, RAM, storage…) with counts.
- Search also finds listings by their details, specifications and questions (“automatic”, “16 GB”).
- Listing form: Details, Questions buyers ask, and a Search readiness checklist.
- Structured data rewritten: one schema.org graph per page with the listing as its type (`Car`,
  `Service`, `Product`), its offer (availability, condition, unit price, rentals as leased), the
  store as a local business with address, map position and opening hours, breadcrumbs, questions
  (`FAQPage`), `WebSite` with a search action, and an `ItemList` on category pages.
- New Admin → Search & AI page: business type, address, map position, opening hours (also shown on
  the About page), the questions customers ask (About page), AI crawler choice (all, answers only,
  none), Google and Bing verification codes, IndexNow, distance and area units, and an overview of
  how many listings have summaries, details, photos and questions.
- `/llms.txt` and `/p/<slug>.md` for AI assistants, `/feeds/products.xml` for Google Merchant Center,
  IndexNow pings when listings change, and robots.txt following the AI choice.
- CSV: new `type` and `details` columns.
- Guide: new Search & AI article; the listing and category articles explain types.
- Existing listings: specification lines that match a detail field of their type (“Year: 2019”)
  become that field once, on the first visit after the update.
- Database migration `0006` adds types, details, questions, filter values and category
  introductions, and includes details, specifications and questions in search.

## 1.6.0

- Admin tour: on their first login every store owner is taken through the admin step by step
  (18 short steps, 17 without a hub): the overview, adding and finding listings, the enquiry
  inbox, contact settings, appearance, texts, password, support access, activity and the guide.
  Each step highlights its part of the page; the menu steps ask the owner to tap the real link.
  It cannot be skipped: until it is finished, every admin page opens on the current step, and a
  reload or the next login continues where it was. Support sessions never see it. Existing owners
  get it once, on their next visit after this update.
- Guide (Admin → Guide, and Account → More on phones): twelve short articles in English and Malay,
  using the store's own words for its items, with search as you type. A **Help** button at the top
  of every admin page opens the part about that page. **Take the tour again** replays the tour,
  which can then be left at any time.
- The finished tour is listed in Account → Activity, and the hub shows which owners have not
  finished it yet.
- Phones: the admin no longer gets wider than the screen on Store settings and Appearance.
- Database migration `0005` adds the tour progress to admin accounts.

## 1.5.0

- Visits on the Overview: page views and visitors per day for 30 days, and the most viewed
  listings. Counted on the server without cookies or stored IP addresses (a salted visitor code that
  changes daily); bots, the admin's own browsing and the Appearance preview are not counted.
- Activity log (Account → Activity): logins, edits, deletions, bulk changes, imports, settings,
  appearance and text changes, enquiries, and every support visit.
- “Forgot password?” on the login page. With a hub connected, the request goes to the person who
  looks after the store, who sends a one-time link (valid for a day) to set a new password; using
  it signs out other sessions. Without a hub the page says whom to ask.
- Hub connection (optional, see the catalog-hub project): with `HUB_URL` and the `HUB_SECRET` key,
  the hub reads the store's status (visits, enquiries, listings, usage, activity, reset requests)
  through signed requests, and can open the admin with a one-time support link. Support sessions
  last two hours and show a banner; owners can turn support access off in Account.
- `scripts/deploy.mjs` adds the store to the hub on each deploy when `HUB_URL` and
  `HUB_REGISTER_KEY` are set. The GitHub deploy workflow passes both.
- Database migration `0004` adds the visit, activity, one-time link and reset request tables. Old
  visit rows are removed by the daily cron.

## 1.4.0

- Appearance page (Admin → Appearance): six ready-made styles (Clean, Bold, Showroom dark,
  Boutique, Friendly, Classic) and every part on its own: fonts (six pairings, self-hosted),
  corners, background (light, warm, dark), listings per row on computers and phones, card or
  compact list, photo shape (square, portrait, landscape, wide), and the home page top (photo
  strip, full-width banner photo or plain text). Home page sections can be reordered and switched
  off. A live preview of the home page, listings or a listing, on a phone or computer, changes as
  you choose; visitors see nothing until you save. The theme colour moved here from Store settings.
- Texts page (Admin → Texts): change any wording visitors see (buttons, headings, labels,
  messages) in English and Malay. Filter by area, search, or show only changed texts; an empty box
  or the standard wording removes a change, and “Put back the standard texts” removes all of them.
  Placeholders such as `{count}` are checked before saving.
- Only the chosen fonts are preloaded. New fonts: Fraunces, Source Sans 3, Barlow and Barlow
  Condensed, Nunito, DM Serif Display and DM Sans (SIL Open Font License, in `public/fonts`).
- The featured row on the home page fills two full rows for 3, 4 or 5 listings per row.
- `npm run i18n:check -- --write` regenerates `src/lib/site-texts.json`, the list of texts on the
  Texts page; the check fails when that list is out of date.

## 1.3.0

- Bahasa Melayu: the whole site and admin area in English and Malay. Choose the store's main
  language and the admin language separately. With the BM / EN switch (on by default) the other
  language is at `/ms/…` (or `/en/…`), linked for search engines with `hreflang`. Optional
  second-language store texts (tagline, headline, intro, about, starting message). “What you sell”
  now has Malay words too; existing stores get the Malay words of their preset.
- Enquiry inbox (Admin → Enquiries): every contact-button tap, with new/handled status, notes,
  filters and CSV export. The menu shows how many are new. Database migration `0003` adds the
  columns; taps older than a week start as handled.
- Duplicate a listing: a hidden copy with the same details, options and photos. Photo files are
  shared, and deleting either listing keeps files the other still uses.
- Photo watermark (Store settings → Photos): store name, custom text or logo on new uploads.
- Free-tier guard (Admin → Usage): Cloudflare free-allowance meters, warnings from 80 %, uploads
  paused at 95 % of photo storage. A daily cron trigger runs the check. Optional account-wide
  numbers with a read-only analytics token. Photos are now served from the edge cache, which cuts
  R2 reads.
- `npm run i18n:check` reports texts without a Malay translation.

## 1.2.0

- “What you sell”: each store chooses what it calls its items (listings, products, cars,
  properties, services or its own words) and its availability labels (“Ready stock”, “Sold”,
  “Open for booking”…). The site and admin use them everywhere. New stores start with the general
  “listings”; stores saved by older versions keep “products”.
- Contact button hints and a few messages no longer say “product” when the store sells something
  else. The search hint no longer mentions materials.

## 1.1.2

- Fix: on phones, a product with many photos (around ten or more) made the whole page wider
  than the screen. The thumbnail strip now scrolls on its own.

## 1.1.1

- Whole prices drop the decimals: RM 235,000 instead of RM 235,000.00. Prices with sen keep
  them (RM 48.90).
- Small catalogs look right: with one or two featured products the home page shows one wide
  photo or two side by side, and counts read “1 product” instead of “1 products”.

## 1.1.0

- Ringgit by default: new stores use MYR (shown as RM) and Malaysian number format. A new
  “Country calling code” setting (default 60) turns local numbers such as 012-345 6789 into
  +60 12-345 6789 for WhatsApp, call and SMS links.
- Product options (size, colour…) with their own price, stock, code and photo.
- CSV export, template and import with preview; bulk edits on the product list.
- Contact-button tap counts and a 30-day enquiries chart on the dashboard.
- Search: plurals and word stems, spelling correction, price and stock filters.
- robots.txt, sitemaps, link-preview images, canonical links.
- First admin account needs the SETUP_TOKEN secret.
- Template updates: deploy script with per-store settings outside `wrangler.jsonc`, a deploy
  workflow, and a weekly workflow that opens a pull request with template changes.
- Optional `CUSTOM_DOMAIN` per store: deploys attach the domain, and the workers.dev address
  redirects to it.
- Migration: `0002_variants_enquiries_search.sql`.

## 1.0.0

- First release: catalog, search, product pages with contact buttons, seller page, admin, PWA.

# Catalog app

A catalog with a public storefront and a seller admin, built as **one Cloudflare Worker**. It suits
anything a customer asks about before buying: products, cars, properties, services. Each store picks
what it calls its items (see *What you sell*).

| Layer | Cloudflare product |
|---|---|
| App server (pages, admin, API) | Workers + [Hono](https://hono.dev) with server-rendered JSX |
| Database (products, options, enquiries, settings, admin users) | D1 (SQLite) with FTS5 full-text search |
| Uploaded photos, logo, CSV files waiting to be imported | R2 |
| CSS, JS, fonts, icons | Workers Static Assets (`public/`) |

There is no separate frontend build. `wrangler deploy` ships everything.

## Features

**Public site**
- Home: headline, large search box, categories, featured products, newest products, seller summary
- Product listing: full-text search with stemming, so “vases” finds “vase” and “lighting” finds “lamp” products in the Lighting category; titles, summaries, codes, categories and option values are searched. A misspelt search with no results is corrected (“vaze” shows results for “vase”, with a link back). Price range and “hide out-of-stock” filters, filters by the details of the category's type (make, year, transmission, fuel for cars; brand, RAM, storage for electronics…), each with its count, category chips whose counts follow the search, sorting, pagination (24 per page)
- Product page: swipeable photo gallery, price and stock (with “per day”, “per month” or “from” for rentals, property and services), key facts of its type (year, mileage, transmission for a car; processor and RAM for a laptop), specifications, questions and answers, seller card, related products
- Listing types: cars and vehicles, electronics, fashion, food, property, services, rentals and general products, side by side in one store. See *Listing types* below
- Product options (for example Size and Colour): each option has its own price, stock, product code and photo. Picking an option updates the price, stock, photo and contact links without reloading, and the address becomes `?v=<id>` so the link opens that option. Cards show “From $X” when options differ in price
- Contact buttons, shown according to the admin's preferences: **WhatsApp, Call, SMS, Email**. WhatsApp, SMS and email messages include the product link and the chosen option (message text is editable in admin). Taps are counted for the admin dashboard: no cookies, no stored IP address (a daily-rotating hashed visitor id), bots ignored, repeats within 30 minutes ignored
- Share button (native share sheet on phones, otherwise copies the link)
- About-the-seller page: story, owner, address and map link, opening hours, contact, social links
- Installable PWA: dynamic manifest using the store name, theme colour and logo, an install button, an iOS “Add to Home Screen” hint, and a service worker for offline use (visited pages and images keep working; other pages show an offline screen)
- Sharing and search engines: link previews (Open Graph and Twitter tags with a PNG or JPEG image, never SVG), structured data on every page (see *Search engines and AI assistants* below), canonical links that keep the category and page, `noindex` on search and filter results, `/robots.txt`, and a sitemap index at `/sitemap.xml` with product sitemaps of 5,000 links each, including photos
- Mobile-first: bottom tab bar, sticky contact bar on product pages, safe-area aware
- English and Bahasa Melayu: every page in both languages, with a BM / EN switch. See *Languages* below
- Transitions: product photos animate from the grid into the product page (View Transitions API), a hero entrance animation, image fade-in, press feedback. `prefers-reduced-motion` is respected

**Admin (`/admin`)**
- First visit creates the admin account, which needs the `SETUP_TOKEN` secret (see Deploy), so nobody else can claim a freshly deployed store; then email and password login (PBKDF2 password hashing, server-side sessions, same-origin checks on every form)
- Overview: enquiries over the last 30 days (daily chart, split by WhatsApp, call, SMS and email, compared with the 30 days before) and the most-asked-about products; a “needs attention” list (out of stock, hidden, no photo, missing store details); recently updated products
- Enquiry inbox: every contact-button tap with the listing, option, method, time and a same-day visitor code; filter by new or handled, method and period; mark handled (one or all), keep a note on each, export to CSV
- Products: search, filter by status and category, sort (including by enquiries), paginated list; add, edit, duplicate (a hidden copy with the same details, options and photos) and delete; multiple photos (resized in the browser to 1600 px JPEG before upload, so they work in WhatsApp previews), choose the main photo, specifications, featured and hidden flags, stock status, "was" price; options with a generator that creates every combination (for example 3 sizes × 2 colours)
- Bulk edits: tick products (or every product matching the current filter) to show, hide, feature, change stock, move category or delete
- CSV export and import: download all products, edit them in Excel or Google Sheets, and upload again. The import shows a preview (new, updated, rows with problems) before saving anything, then saves in small steps with a progress bar. See *CSV format* below
- Categories: add, rename, reorder, delete; give each a listing type and an introduction
- Photo watermark (optional): the store name, your own text or the logo, stamped in a corner or the centre of every photo uploaded from then on
- Usage: Cloudflare free-allowance meters and a guard. See *Free-tier guard* below
- Appearance: ready-made styles, fonts, corners, background, layout and photo shape, home page top and section order, with a live preview. See *Appearance and texts* below
- Texts: change any wording visitors see, in English and Malay
- Search & AI: business type, address, map position, opening hours, the questions customers ask, what AI crawlers may do, Google and Bing verification, IndexNow. See *Search engines and AI assistants* below
- Search readiness: each listing's form shows what would help it be found (summary, description, photos, details, questions)
- Store settings: languages, what the store sells (the word for its items and its availability labels, in English and Malay), logo upload (also generates the app icons), store name and tagline, home headline, about text, owner, address, hours, map link, currency and number format, WhatsApp, phone and email, which contact methods to show, the message template, and social links
- Visits: page views, visitors and the most viewed listings over 30 days, counted without cookies
- Account: change password, recent activity (yours, support's and enquiries), support access switch, log out
- Admin tour and guide: a step-by-step tour on the owner's first login (required once), and a searchable guide in English and Malay with a Help button on every page. See *Admin tour and guide* below
- Forgotten password: “Forgot password?” sends a request to the hub; see *Hub* below
- Sales team (switched on per store from the hub): salespeople with their own login that shows only what the owner allows, a personal link that sends buyers to their WhatsApp, and leads counted per salesperson. See *Sales team* below
- Listing location: state, town, optional street address and map link per listing (or the store's own place), Open in Maps, State and Town filters when listings are in several places. See *Listing location* below
- Reviews (switched on per store from the hub): one-time review links for buyers, every review read by the owner first, public replies, and the owner's choice of what the site shows. See *Reviews* below
- AI assistant (switched on per store from the hub): connect Claude, ChatGPT or another AI app through MCP and manage listings by asking it, with the store's own login and permissions. See *AI assistant* below

## Run locally

```bash
npm install
cp .dev.vars.example .dev.vars   # sets SETUP_TOKEN for the local admin setup
npm run db:migrate        # create tables in the local D1 database
npm run db:seed           # optional: demo store with 184 products
npm run dev               # http://localhost:8787  (admin: /admin)
```

Screenshots and end-to-end checks (with the dev server running on a freshly seeded database):

```bash
node scripts/screenshots.cjs   # writes screenshots/desktop/*.png and screenshots/mobile/*.png
```

## Deploy to Cloudflare

To run several stores from this template and give each one template updates, follow
[docs/TEMPLATE.md](docs/TEMPLATE.md). It covers automatic deploys from GitHub and a weekly pull
request with template changes. To deploy one store from your computer:

```bash
npx wrangler login
npx wrangler d1 create my-store-db
npx wrangler r2 bucket create my-store-media
cp store.config.example.json store.config.json   # fill in the names and the database id
npm run deploy                                   # applies migrations, then deploys
npx wrangler secret put SETUP_TOKEN --name my-store   # a long random value; keep it
```

`wrangler.jsonc` keeps template placeholders; `npm run deploy` writes `wrangler.deploy.json` with
the store's own names (git-ignored). Then open `https://my-store.<subdomain>.workers.dev/admin` and
create the admin account; the form asks for the setup token. Without the secret, setup is locked on
any address other than localhost. Once the account exists the token is no longer used. Use
**Store settings** to fill in the store's details, or run `npm run db:seed:remote` first to try the
demo data.

The AI assistant (see *AI assistant*) keeps its sign-ins in a KV namespace. `npm run deploy` finds or
creates one named `<worker>-oauth` and binds it as `OAUTH_KV` (set `KV_NAMESPACE_ID` to use another).
If the deploy cannot make it, the store deploys without it and the assistant stays unavailable.

To use your own domain, set `CUSTOM_DOMAIN` (for example `shop.example.my`) in `store.config.json` or as a GitHub variable. The domain must be on Cloudflare in the same account. Deploys attach it, and the workers.dev address redirects to it.

## What you sell

Every text that names the store's items uses words from **Store settings → What you sell**, on the
site and in the admin: “All cars”, “Ask about this property”, “Add service”. Presets fill in the words
and the four availability labels, and every field can be changed:

| Preset | Items | Available now | Almost gone | No longer available | Can be ordered or booked |
|---|---|---|---|---|---|
| Listings (general, the default) | listing / listings | Available | Only a few left | Unavailable | Available to order |
| Products | product / products | In stock | Only a few left | Out of stock | Available to order |
| Cars | car / cars | Ready stock | Few units left | Sold | Open for booking |
| Properties | property / properties | Available | Few units left | Sold or rented | Coming soon |
| Services | service / services | Available | Limited slots | Fully booked | Taking bookings |

Web addresses stay the same whatever the words (`/products`, `/p/<slug>`), so links keep working
after a change. Stores saved with template 1.1 or older keep “products” until the owner picks
something else. CSV imports accept the state names (`in_stock`…) or any preset's label.

## Languages

The site and the admin area work in **English** and **Bahasa Melayu**. In **Store settings → Language**:

- **Main language of the store**: pages open in it at their plain address (`/products`). Write your
  titles and descriptions in this language; they are shown as written in both languages.
- **BM / EN switch** (on by default): the other language lives under `/ms/…` (or `/en/…` when Malay
  is the main language), with a switch in the header. Pages tell search engines about each other
  (`hreflang`), and each language is its own canonical address. Turn it off and `/ms/…` redirects
  to the plain address.
- **Store texts in the other language** (optional): tagline, home headline and intro, about text and
  the WhatsApp/SMS/email starting message. Empty fields show the main-language text.
- **Admin area language**, chosen separately.
- **What you sell** has English and Malay words side by side (“car” / “kereta”, “Sold” / “Telah dijual”).

Translations live in `src/lib/i18n-ms.json`, keyed by the English text. `npm run i18n:check` lists
any text in the code that has no Malay version yet (and fails, so it can run in CI).

## Appearance and texts

Owners can make the store their own without touching code.

**Appearance** (Admin → Appearance) starts with six styles: Clean, Bold, Showroom (dark),
Boutique, Friendly and Classic. Picking one sets everything below, which can then be changed
one by one:

| Setting | Choices |
|---|---|
| Theme colour | presets or any colour; a warning appears when text on it would be hard to read |
| Fonts | Modern, Classic, Sporty, Friendly, Elegant, or Phone default (the device's own font, no download) |
| Corners | sharp, soft, round |
| Background | light, warm, dark |
| Listings per row | 3, 4 or 5 on computers; 1 or 2 on phones |
| Listing layout | photo cards, or a compact list (photo beside the text) |
| Photo shape | square, tall (4:5), landscape (4:3), wide (16:9) |
| Home page top | text with photos, a large banner photo (upload one, or the first listing photo is used), text only |
| Home page sections | Featured, Just added, About the seller: reorder or switch off |

The preview beside the form shows the home page, the listings page or a listing, on a phone or a
computer, and follows every change before saving. Each setting becomes a `data-*` attribute on
`<html>` that `public/styles.css` reacts to, so a page carries no extra CSS or JavaScript for it.

**Texts** (Admin → Texts) lists every text visitors see, grouped by where it appears. Type a new
wording for English, Malay or both; an empty box keeps the standard text. Words in braces, such as
`{count}`, are filled in by the site and must stay. Admin pages keep the standard wording. The
list is generated by `npm run i18n:check -- --write` into `src/lib/site-texts.json`.

Fonts are self-hosted from `public/fonts` under the SIL Open Font License: Bricolage Grotesque,
Albert Sans, Fraunces, Source Sans 3, Barlow, Barlow Condensed, Nunito, DM Serif Display and
DM Sans. Only the chosen pair is preloaded.

## Listing types

A store can sell cars, laptops, clothes, food, property, services and rentals at the same time. Each
category has a type (Admin → Categories), and a listing can override it; categories without one use
the store's usual type (Store settings → What you sell, set automatically from the word for its
items: “cars” means vehicles, “laptops” electronics, “services” services).

| Type | Detail fields | Filters | schema.org |
|---|---|---|---|
| General products | brand, model, condition, colour, material, size, weight, warranty, barcode | brand, condition | `Product` |
| Cars and vehicles | make, model, variant, year, mileage, transmission, fuel, engine, body, colour, condition (new, recond, used), seats, drive, previous owners | make, year, transmission, fuel, body, condition | `Product` + `Car` |
| Electronics | brand, model, processor, RAM, storage, screen, graphics, OS, battery, condition, colour, warranty, barcode | brand, RAM, storage, condition | `Product` |
| Fashion | brand, size, colour, material, for (men, women…), condition, care | brand, for, condition | `Product` |
| Food | halal, portion, ingredients, contains, suitable for, keeps for, order ahead | halal | `Product` (`HalalDiet`) |
| Property | sale or rent, property type, location, built-up, land, bedrooms, bathrooms, tenure, furnishing, price is | sale or rent, type, location, bedrooms, tenure | `Product`, leased offers for rent |
| Services | type of service, price is, area covered, duration, includes, how to book, guarantee | area | `Service` |
| Rentals | price is (per hour, day, week, month), minimum, deposit, includes, pick-up or delivery, brand, model, condition | brand, condition | `Product`, leased offer with a unit price |

Values are stored as the owner typed them (`products.attrs`). Fields with suggestions recognise other
wordings (“Auto”, “AT”, “Automatik” are all Automatic), so pages show the standard word in the
page's language, filters group them (`products.facets`) and structured data uses the schema.org
term. Distances and areas use kilometres or miles and square feet or square metres by country
(Admin → Search & AI). Specification lines whose label matches a field (“Year: 2019”, “Tahun: 2019”)
fill that field, for listings written before types existed and for spreadsheet imports; when a
listing's type changes, details the new type has no field for go back to its specifications, so
nothing is lost. The fields and their wording are in `src/lib/kinds.ts`.

## Search engines and AI assistants

- **Structured data** (schema.org JSON-LD, one `@graph` per page): each listing as its type (`Car`
  with make, model, year, mileage, transmission and fuel; `Service` with provider and area;
  `Product` with brand, condition, barcode), its offer (price or price range, availability,
  condition, unit price, leased or sold, the store as seller), breadcrumbs and its questions as
  `FAQPage`. The store is one node (`/#store`) of its business type (`AutoDealer`,
  `ElectronicsStore`…) with address, map position, opening hours, phone, area served and social
  links. The home page adds `WebSite` with a search action, category pages a `CollectionPage` with
  an `ItemList`, and the About page the store's questions.
- **robots.txt** follows Admin → Search & AI → AI assistants: allow all; answers only (blocks
  training crawlers such as GPTBot, ClaudeBot, Google-Extended and CCBot, allows OAI-SearchBot,
  Claude-SearchBot, PerplexityBot and the like); or block AI. It also sends a `Content-Signal`
  line. Cloudflare's own managed robots.txt, if switched on for the domain, is added in front by
  Cloudflare and the admin page warns about it.
- **`/llms.txt`**: the store, its contact details, hours, categories, the newest 200 listings with
  price and key facts, and its questions, as Markdown for AI assistants. Each listing is also
  available as Markdown at `/p/<slug>.md` (linked from its page). Both are hidden when AI is blocked.
- **`/feeds/products.xml`**: a Google Merchant Center feed for free listings in Google Shopping.
  Listings of the general, electronics, fashion and food types with a price and a photo; cars,
  property, services and rentals are left out because Merchant Center does not accept them there.
- **IndexNow**: adding, editing, hiding or deleting listings tells Bing, Yandex, Naver and Seznam
  within minutes. The key is created on first use and served at `/<key>.txt`. Local addresses are
  never announced.
- Google and Bing verification codes go in Admin → Search & AI, which also lists the addresses to
  give them (sitemap, feed).

## Admin tour and guide

The first time an owner logs in, the admin walks them through itself: each step highlights a part of
a page and explains it, and the steps that move to another page ask them to tap the real menu link.
The tour is required once. Until it is finished every admin page opens on the current step, and a
reload or a new login continues from there. When it is finished the owner lands on the Overview and
never sees it again unless they choose **Take the tour again** in the Guide; that replay can be left
with **Exit tour** or Escape. Support sessions from the hub never get the tour.

**Guide** in the menu (on phones: Account → More) has short articles on every part of the admin,
in the admin's language and with the store's own words for its items, filtered as you type. The
**Help** button at the top of each admin page opens the article for that page.

The steps and articles are in `src/lib/guide.ts`, in English and Malay side by side. Each step names
its page and the elements to highlight (`data-tour="…"` attributes or CSS selectors; if none is
visible the step shows in the middle of the screen). `public/tour.js` draws the tour. The owner's
progress is saved in `admin_users.guide_step` and the finish time in `guide_done_at`, which the hub
also shows.

## Hub

The separate **catalog-hub** project is one dashboard for all your stores: visits, enquiries,
storage, domain expiry, activity, password reset requests, and an **Open admin** button. A store
joins it with two settings:

| Setting | Where | What it is |
|---|---|---|
| `HUB_URL` | `store.config.json` or a GitHub variable | the hub's address, e.g. `https://hub.example.my` |
| `HUB_REGISTER_KEY` | environment or a GitHub secret, where you deploy from | the hub's `REGISTER_KEY` |

With both set, `scripts/deploy.mjs` creates a key for the store on every deploy, saves it as the
`HUB_SECRET` secret and registers the store with the hub. Requests between them are signed with that
key (HMAC-SHA256, refused after five minutes; `src/lib/hub-sign.ts`), at `/api/hub/status`,
`/api/hub/login-link`, `/api/hub/reset-link` and `/api/hub/features`. Without `HUB_SECRET` those addresses answer 404.

Stores the hub creates itself (self-serve) also use `/api/hub/owner`, which sets up the owner (no
password yet), the store's name, language and WhatsApp, and starter categories, a look and item words
for its type of listings (`src/lib/starters.ts`), and answers a one-time link for the owner to set
their password; and `/api/hub/daily`, which runs the daily jobs those stores have no cron for
(`src/lib/daily.ts`).

What the owner sees and controls:
- **Forgot password?** on the login page sends a request to the hub. The person who looks after
  the store sends back a one-time link, valid for a day, by WhatsApp or email.
- **Support access** (Account): the hub can sign in with a one-time link for a two-hour session
  that shows a banner. Each visit and every change is in **Account → Activity**. Switching it off
  also ends an open support session.

## Free-tier guard

Everything runs on Cloudflare's free allowance. **Usage** in the admin shows how close the store is:

| Meter | Free allowance | Past it |
|---|---|---|
| Photo storage (R2) | 10 GB | billed, US$0.015 per GB a month |
| Uploads and listings (R2 Class A) | 1 million a month | billed |
| Photo reads (R2 Class B) | 10 million a month | billed |
| Database storage (D1) | 500 MB per database, 5 GB per account | writes fail |
| Database rows read / written (D1) | 5 million / 100,000 a day | queries fail until 00:00 UTC |
| Page requests (Workers) | 100,000 a day | requests fail until 00:00 UTC |

- Checked once a day (a cron trigger in `wrangler.jsonc`), whenever an admin page finds the last
  check older than a day, and with **Check now**.
- From **80 %** every admin page shows a warning; from **95 %** of photo storage or uploads the
  guard pauses new photo uploads (form, CSV import downloads and logo), so nothing is billed. The
  store itself keeps working. The guard can be switched off on the same page.
- Photos are served through Cloudflare's edge cache, so repeat views do not count as R2 reads.
- **Several stores on one account share the allowance.** Without a token the page counts only this
  store's bucket and database. To see the whole account, create an API token with *Account
  Analytics: Read* and save it with `npx wrangler secret put CF_ANALYTICS_TOKEN`; deploy with
  `CLOUDFLARE_ACCOUNT_ID` set (or `CF_ACCOUNT_ID` in `store.config.json`). The token can only read
  usage numbers.

## Currency and phone numbers

New stores use Malaysian ringgit (MYR, shown as `RM 1,234.50`) and the Malaysian number format.
Change both in **Store settings → Store details**. Phone and WhatsApp numbers can be typed the local
way (`012-345 6789`): numbers starting with 0 get the **country calling code** (default `60`) in
WhatsApp, call and SMS links.

## Sales team

Switched on for a store from the hub (**Features → Sales team**, with an optional limit on how many
salespeople); off everywhere until then, and off again if the store loses its `HUB_SECRET`. When it
is on, the owner gets **Sales team** in the admin menu.

**Owner, on the Sales team page**
- Add a salesperson: name, login email, WhatsApp, an optional phone for calls and photo. The page
  gives a one-time link (24 hours) to send them on WhatsApp; opening it sets their password and
  signs them in. **New password link** makes another (their “Forgot password?” comes to the owner,
  not the hub).
- What each one can see and do: hidden listings, the lowest price, private notes, leads (none,
  only the buyers they bring, or everyone's), and adding and editing listings.
- Switch someone off (signed out at once; their link goes to the store's own number) or remove them
  (their login, link and photo go; their past leads keep their name).

**Salesperson**
- Menu: Overview, Stock, Leads (if allowed), Account, Guide, and a short tour of their own on the
  first login.
- Overview: their personal link (`/s/<code>`, also `?s=<code>` on any page) with WhatsApp share,
  copy and a QR code, and their latest leads.
- Stock: every listing on the site, plus hidden ones if allowed, with WhatsApp share buttons that
  carry their link. The lowest price and private note show read-only when allowed.
- With editing allowed they can change a listing's text, details, price, availability and photos.
  They cannot show, hide, feature, duplicate or delete, and listings they add stay hidden until the
  owner shows them (marked “Added by …” in the owner's list).

**Buyers** who open a salesperson's link see “Your salesperson: …” on every page for 30 days (the
`rep` cookie; the latest link wins). WhatsApp, call and SMS buttons go to that salesperson; email
stays the store's. Every enquiry is recorded with the salesperson, so the owner sees leads per
salesperson on the Overview and in Enquiries (filter and CSV column).

**Owner-only listing fields:** each listing has a lowest price and a private note (CSV columns
`lowest_price` and `private_note`). Buyers never see them.

## Reviews

Switched on for a store from the hub (**Features → Reviews**); off everywhere until then, and off
again if the store loses its `HUB_SECRET`. Switching it off hides everything and deletes nothing.
When it is on, the owner gets **Reviews** in the admin menu, with a count of new reviews.

**Asking for a review.** **Ask for a review** is on each enquiry, each listing's edit page, and the
Reviews page (about a listing or the store in general). It makes a link (`/r/<token>`) that works
once, for 60 days, and is shown only then: send it on WhatsApp with the button or copy it. Only a
hash of the token is stored; links used, cancelled or expired more than 30 days ago are cleared. A link made from a salesperson's lead, or by the salesperson (from
Stock or Leads), credits that salesperson.

**The buyer** opens the link and gives 1 to 5 stars, an optional comment (up to 1,000
characters), the name to show (up to 60) and an optional private note that only the owner sees.

**Owner, on the Reviews page:** tabs Waiting, On the site, Hidden and Links not used yet (20 a page); show,
hide, reply in public, or delete; averages of all reviews and of the ones on the site. Settings:
- Show reviews on the site (on by default). Off: no reviews anywhere on the site.
- Show reviews from links straight away (off by default: every review waits for the owner).
- Show the star average and how many reviews (on by default).
- Let anyone write a review on `/reviews` (off by default). These are marked “Unverified”, always
  wait for the owner, and are limited to one per visitor a day and 20 per store a day (days start at midnight Malaysia
  time); bots and posts from other websites are refused.

**On the site** (shown reviews only): `/reviews`, a Reviews section on the home page (move or hide
it in Appearance), the average on the About page, a
link with the count in the footer, and a listing's reviews under it. A review shows “Served by …” while its salesperson is active and Sales team is on. Private notes
never leave the admin. There is no review structured data for search engines (Google does not show
stars for reviews a business collects about itself).

**Salespeople** see their own reviews that are on the site, and their average, on their Overview (while the site shows reviews).

## AI assistant

Switched on for a store from the hub (**Features → AI assistant**); off everywhere until then, and
off again if the store loses its `HUB_SECRET` or its `OAUTH_KV` binding. While it is off, every
assistant address (`/mcp`, `/authorize`, `/oauth/token`, `/register`, `/.well-known/oauth-…`)
answers 404 and nothing is written.

**Connecting.** The admin's **AI assistant** page shows the store's connection address
(`https://<store>/mcp`) with steps for Claude (Settings → Connectors → Add custom connector) and
ChatGPT (Settings → Connectors, or Apps with developer mode). The app registers itself (OAuth
dynamic client registration), sends the person to the store's own login, then to an approval page
("Catalogger · <store>"). Support sign-ins from the hub cannot approve. The page lists connected apps
(when connected, last used) with **Disconnect**; the owner sees everyone's.

**Tools** (MCP server "Catalogger: <store>", stateless Streamable HTTP):

| Tool | What it does | Who |
|---|---|---|
| `store_summary` | name, address, currency, counts (shown, hidden, sold), categories | all |
| `find_listings` | words, category, availability, shown/hidden, price range, state and town; 20 a page | all (salespeople: what they may see) |
| `get_listing` | everything about one listing: options with prices, location, photos, views and enquiries (30 days); lowest price and private note when allowed | all |
| `add_listing` | a new listing, hidden unless `show: true`; photos from web addresses; an unknown category is created (owner) | owner; salespeople with "edit" (always hidden, no new categories) |
| `update_listing` | only the fields given change; a new price or availability applies to every option | owner; salespeople with "edit" |
| `set_availability` | in stock / low / sold / to order on up to 50 listings and all their options | owner; salespeople with "edit" |
| `show_or_hide` | show or hide listings on the site | owner |
| `delete_listing` | delete a listing and its photos (marked destructive, so apps ask first) | owner |
| `recent_activity` | views and enquiries over 1–90 days: totals, most viewed, most asked about, viewed but never asked about, latest enquiries | owner; salespeople by their "leads" permission |

Changes go through the same save as the admin form (search index, filters, IndexNow) and appear in
Account → Activity as `assistant_<tool>` with the person and app name.

**Salespeople** connect only when the owner switches on **May connect an AI assistant** for them on
the Sales team page. Switching that off, switching the person off, removing them, switching Sales
team off, or switching the feature off ends their connections at once.

**Free plan.** KV allows about 1,000 writes a day per Cloudflare account, so: access tokens last a
day and refresh tokens 30 days; new apps are limited to 3 an hour per address and 10 a day per
store; tool calls to 60 a minute and changes to 500 a day per connection; "last used" is written at
most hourly. Counters and connections live in D1 (`assistant_grants`, `assistant_counts`, migration
`0010`). The hub's status shows connections and calls in the last 7 days.

## Plans (self-serve stores)

Stores the hub creates by sign-up have a plan, set by the hub (`POST /api/hub/plan`, signed like the
other hub calls; settings key `plan`): `trial` with its end date, `active`, or `managed` (no
billing: every store deployed by hand, and the default). While a store is on its trial, the owner's
admin shows “N days left in your free trial” (“Last day…” at the end); salespeople do not see it.
In this version nothing is locked when a trial ends; billing (choosing a plan, paying, locking) is
the next part. The hub's status shows the plan (`plan` in `/api/hub/status`).

## Listing location

Each listing can say where it is: a **state** (Malaysia's 13 states and 3 federal territories, with
English and Malay names), a **town**, and optionally a **street address** and a **map link**
(`https://` only). On the listing form these are in the **Location** box:

- "Same as the store" (the default) uses the store's own place from **Search & AI** (city and state).
  Typing a town with "Same as the store" saves the store's state with it.
- Towns already used are suggested as you type.
- The street address shows on the listing only when you fill it in.

Buyers see "📍 Kota Bharu, Kelantan" and **Open in Maps** (your map link, or a Google Maps search) on
the listing page. When the store's published listings are in more than one place, cards show the town
and the list has **State** and **Town** filters (`?state=png&town=Georgetown`), and listings at the
store count under the store's place. Search finds listings by town or state in either language.
Structured data gives each offer an `availableAtOrFrom` place (services: `areaServed`).

In bulk: **Set location…** on Products. In CSV: columns `state` (name or code, English or Malay),
`town`, `address`, `map_link`. Stores outside Malaysia (Search & AI country) have no state field; town,
address and map link work the same.

Property listings from before 1.11 had a free-text Location detail; it is converted once into state,
town and street address.

## CSV format

Download **Products → Export** for a full example, or **Import → template** for an empty sheet. Only `title` is required for new products. A row with an `id`, or a `slug` that already exists, updates that product. **A column left out of the sheet keeps each product's current value**, so a sheet with just `slug` and `price` changes prices only. An empty cell in a column that is present clears that value.

| Column | Format |
|---|---|
| `category` | Category name; a new name creates the category |
| `price`, `compare_price` | `45` or `45.50`; empty price means “Price on request” |
| `availability` | `in_stock`, `low_stock`, `out_of_stock` or `preorder` |
| `featured`, `published` | `yes` or `no` |
| `type` | Listing type: `general`, `vehicle`, `electronics`, `fashion`, `food`, `property`, `service` or `rental`; empty uses the category's type |
| `details` | The type's detail fields, `Make: Toyota \| Year: 2019 \| Mileage: 45000`. Labels the type does not have are kept as specifications |
| `specs` | `Material: Stoneware \| Size: 18 cm` |
| `lowest_price`, `private_note` | Only for the owner and the sales team; never shown to buyers |
| `images` | Photo addresses separated by `\|`; web addresses are downloaded into R2 (JPEG, PNG, WebP, GIF or AVIF, up to 10 MB) |
| `option1_name`, `option2_name` | For example `Size` and `Colour` |
| `variants` | Entries separated by `\|`, each `values; price; availability; SKU`, for example `Small / Blue; 45.00; in_stock; VAS-S-B \| Large / Blue; 65.00; low_stock; VAS-L-B`. An empty price uses the product price. Options that already exist (same values) keep their id and photo, so shared `?v=` links keep working |

Files can have up to 2,000 rows (5 MB). Cells starting with `=`, `+`, `-` or `@` are exported with a leading apostrophe so spreadsheet apps do not run them as formulas.

## Limits worth knowing

- The Workers Free plan allows 50 database or storage calls per request. CSV imports and bulk edits are split into steps that stay under that, and enquiry counting uses 3 to 4 calls per tap.
- The photo watermark is drawn in the browser while the photo is resized. JPEG, PNG and WebP uploads get it; GIF and AVIF uploads, photos downloaded by a CSV import, and photos uploaded before it was switched on do not.
- Each counted page view costs two or three database writes (five million reads and 100,000 writes a day are free), so a store gets roughly 35,000 counted page views a day before visits alone reach the write limit.
- Password hashing uses PBKDF2 with 100,000 iterations. That has not been measured on a deployed Worker. The Free plan's 10 ms CPU limit per request may be too tight for a login; if logins fail with a CPU-limit error, use the Paid plan or lower the iteration count in `src/lib/auth.ts`.

## Project layout

```
src/index.tsx            app entry: settings middleware, security headers, error pages
src/routes/              site.tsx (public pages, sitemaps, media), admin.tsx, api.ts (enquiry counter), hub.ts (signed hub API)
src/lib/                 auth, settings, product queries and search, saving products, CSV, enquiries, media uploads
src/views/site/          public pages (layout, home, listing, product, about)
src/views/admin/         admin pages
public/                  styles.css, admin.css, app.js, admin.js, tour.js, sw.js, fonts, icons
migrations/              D1 schema
src/lib/i18n.ts          languages: t('…') translation, /ms/… addresses; i18n-ms.json holds the Malay texts
src/lib/appearance.ts    styles, fonts and layout choices (Admin → Appearance)
src/lib/visits.ts        cookie-less visit counts; activity.ts the activity log; hub-sign.ts signed hub requests
src/lib/guide.ts         the admin tour steps and guide articles (English and Malay); public/tour.js draws the tour
src/lib/usage.ts         free-tier meters (R2 bucket list, D1 size, optional account-wide GraphQL)
scripts/i18n-check.mjs   lists texts missing from a translation
scripts/seed.mjs         demo data generator
scripts/deploy.mjs       deploy with the store's own names and ids (migrations first)
scripts/template-sync.sh merge template updates into a branch
.github/workflows/       deploy on push to main; weekly template update pull request
docs/TEMPLATE.md         running many stores from the template
scripts/screenshots.cjs  Playwright walkthrough and screenshots
```

Demo products use generated SVG illustrations (`/ph/...`) until real photos are uploaded.

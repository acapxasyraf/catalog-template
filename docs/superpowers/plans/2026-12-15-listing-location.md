# Listing location (template 1.11.0) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every listing can say where it is (state, town, optional street address and map link), falling back to the store's place; buyers see it, filter and search by it; search engines get it; owners set it on the form, in bulk and by CSV.

**Architecture:** Four columns on `products` plus a derived `place_text` for search, maintained by the app. One pure module, `src/lib/location.ts` (states, name matching, parsing old values, the place a listing shows), used by the listing form, the site views, filters, structured data, Markdown, CSV and the one-off conversion of property's old `location` detail (run by the existing listings-version refresh).

**Tech Stack:** Hono JSX on Workers, D1 (FTS5 search). Store e2e scripts with Playwright; pure functions tested with `node --test --experimental-strip-types`.

**Spec:** `docs/superpowers/specs/2026-12-15-listing-location-design.md` (with its "Calls made after the builder check", which bind).

## Global Constraints

- Columns: `products.state TEXT NOT NULL DEFAULT ''` (state code or ''), `town TEXT NOT NULL DEFAULT ''` (≤ 60), `address TEXT NOT NULL DEFAULT ''` (≤ 200), `map_url TEXT NOT NULL DEFAULT ''` (≤ 500, `https://` only), `place_text TEXT NOT NULL DEFAULT ''`; index `(published, state, town)`. Migration `0009_location.sql`.
- State codes and names (EN / MS): jhr Johor / Johor, kdh Kedah / Kedah, kel Kelantan / Kelantan, mlk Melaka / Melaka, nsn Negeri Sembilan / Negeri Sembilan, phg Pahang / Pahang, png Penang / Pulau Pinang, prk Perak / Perak, pls Perlis / Perlis, sbh Sabah / Sabah, swk Sarawak / Sarawak, sgr Selangor / Selangor, trg Terengganu / Terengganu, kul Kuala Lumpur / Kuala Lumpur, lbn Labuan / Labuan, pjy Putrajaya / Putrajaya. Matching ignores case, dots and the words "negeri", "wilayah persekutuan", "WP"; also accepts "N. Sembilan", "NS", "KL", "P. Pinang", "Pulau Pinang", "Penang", "Malacca", "Johore", the code itself.
- A listing's shown place: its own state/town when either is set (never mixed with the store's); else the store's (Search & AI city, region matched to a code); else none.
- State field, filter and CSV state checks only when the store's Search & AI country is `MY`.
- Street address shown only when filled in; never derived.
- Filters appear only when published listings have ≥ 2 different shown places.
- Every new text in English and Malay; `npm run i18n:check` 100%.
- package.json 1.11.0; `ASSET_VERSION` '20'; `sw.js` VERSION 'v20'; `LISTINGS_VERSION` '1.11.0'.
- Commits end with the session's Co-Authored-By / Claude-Session trailers.

## Review Focus

1. A town typed with State left on "Same as the store" saves the store's state; a town imported by CSV with no state shows only the town and is reachable through the Town filter.
2. Old property `location` values of every shape ("Kota Bharu", "Kota Bharu, Kelantan", "No 5, Jalan X, 15000 Kota Bharu, Kelantan", "Penang") convert once, nothing lost, nothing shown twice, and never appear as a specification afterwards.
3. A map link that is not `https://` (e.g. `javascript:`) is refused; town and address text are escaped everywhere.
4. One-shop store: no filter, no town on cards, but the listing page and structured data still give the store's place.
5. Malay pages show Malay state names ("Pulau Pinang") and the same filter values as English ones.

---

### Task 1: Location module, columns, search

**Files:** Create `src/lib/location.ts`, `scripts/location.test.mjs`, `migrations/0009_location.sql`, `scripts/location.cjs` (e2e, grown by every task); Modify `src/lib/types.ts` (`ProductRow` fields), `src/lib/save.ts` (`upsertProduct` writes the columns and `place_text`).

**Interfaces:**
- Produces: `STATES: { code: string; en: string; ms: string }[]`; `stateCode(name: string): string` ('' when unknown); `stateName(code: string, lang: 'en' | 'ms'): string`; `parseOldLocation(text: string): { state: string; town: string; address: string }`; `type Place = { state: string; town: string; address: string; mapUrl: string; fromStore: boolean }`; `placeOf(p: { state: string; town: string; address: string; map_url: string }, s: Settings): Place | null`; `placeLabel(pl: Place, lang): string` ("Kota Bharu, Kelantan"); `mapsHref(pl: Place): string` (the map link, else `https://www.google.com/maps/search/?api=1&query=` + address, town, state, Malaysia); `cleanMapUrl(v: string): string` ('' unless https); `placeText(p): string` (town + both state names, for search).
- `0009_location.sql`: the columns and index; `products_fts` triggers recreated to append `p.place_text` to `extra` (products and variants triggers, as in 0006).

- [ ] `scripts/location.test.mjs`: `stateCode` for "Pulau Pinang", "penang", "P. Pinang", "KL", "Wilayah Persekutuan Kuala Lumpur", "N. Sembilan", "kel" → png, png, png, kul, kul, nsn, kel; "Bangkok" → ''. `parseOldLocation`: "Kota Bharu" → {'' , Kota Bharu, ''}; "Kota Bharu, Kelantan" → {kel, Kota Bharu, ''}; "No 5, Jalan Sultan, 15000 Kota Bharu, Kelantan" → {kel, Kota Bharu, "No 5, Jalan Sultan, 15000 Kota Bharu"}; "Penang" → {png, '', ''}. `placeOf`: own town only → town only, fromStore false; empty with store city "Kota Bharu" region "Kelantan" → {kel, Kota Bharu, fromStore true}; empty with store region "Klang Valley" → town = city only, state ''. `cleanMapUrl('javascript:alert(1)')` → ''. Run: `node --test --experimental-strip-types scripts/location.test.mjs`. Expected: FAIL (module missing). Implement. Expected: PASS.
- [ ] `location.cjs` section `data`: with `wrangler d1 execute`, set one listing's town/state/place_text to Kota Bharu/kel/`placeText` and another's to Georgetown/png (the form comes in Task 2); search `?q=kota bharu` and `?q=pulau pinang` each find the right one. Expected FAIL before 0009 (no such columns), PASS after.
- [ ] Commit.

### Task 2: Owner: listing form, bulk, town suggestions

**Files:** Modify `src/views/admin/pages.tsx` (Location box in the listing form; "Set location" bulk action), `src/routes/admin.tsx` (read and save fields; bulk action `location`; `GET /admin/towns` JSON for suggestions), `public/admin.js` (suggestions via `<datalist>`).

**Interfaces:** form fields `state` (select: "" = Same as the store, then STATES; hidden unless store country MY), `town`, `address`, `map_url`. Saving: town set and state "" and store country MY → state = store's matched state. Map link through `cleanMapUrl`; a refused link shows a field error. Bulk `action=location` with `state`, `town`.

- [ ] `location.cjs` section `owner`: open a listing, set State Pulau Pinang + town "Georgetown" → saved; town "Kota Bharu" with "Same as the store" (store region Kelantan) → state kel; `javascript:` map link → error, nothing saved; bulk-select two listings → "Set location" Johor / Johor Bahru → both set; `/admin/towns` lists the three towns; a salesperson with editing allowed can set it. Expected FAIL, then PASS. Commit.

### Task 3: Buyers: listing page, cards, filters

**Files:** Modify `src/views/site/product.tsx` (place line + Open in Maps), `src/views/site/components.tsx` (`ProductCard` town when `multiPlace`), `src/views/site/products.tsx` (State and Town filters), `src/lib/products.ts` (`ListOptions.state`, `.town`; `placeCounts(db, o)` → `{ multi: boolean; states: {code,n}[]; towns: {town,n}[] }` counted on shown places, store fallback included), `src/routes/site.tsx` (read `?state=&town=`, pass counts; keep them in pagination and canonical rules like other filters: filtered pages `noindex`).

- [ ] `location.cjs` section `buyers` (demo seed: one shop, store city Kota Bharu, region Kelantan): one-shop store → listing page shows "Kota Bharu, Kelantan", no filter, no town on cards; give two listings own places (Penang/Georgetown, Johor/Johor Bahru) → filter appears with counts (Kelantan = the rest), `?state=png` shows one, Town list narrowed; a town-only listing ("Ipoh", no state) appears in the Town list and `?town=Ipoh` finds it; `/ms/products` shows "Pulau Pinang" and the same `?state=png`; address and town with `<b>` render as text; Open in Maps href is the map link or the Google search. Expected FAIL, then PASS. Commit.

### Task 4: Search engines and AI assistants

**Files:** Modify `src/lib/structured.ts` (`productNode`: `offers.availableAtOrFrom` Place/PostalAddress, or `{ '@id': storeId(origin) }` when the place is the store's; Service: `areaServed`), `src/lib/aiseo.ts` (`productMarkdown` "Location:" line; `llmsTxt` listing lines with town).

- [ ] `location.cjs` section `seo`: JSON-LD of a Georgetown listing has `availableAtOrFrom.address` {addressLocality Georgetown, addressRegion Penang, addressCountry MY}, no streetAddress; with an address → streetAddress; a one-shop listing → `availableAtOrFrom['@id']` ends `/#store`; a service listing → `areaServed`; `/p/<slug>.md` has "Location: Georgetown, Penang"; no `address` key on any Product. Expected FAIL, then PASS. Commit.

### Task 5: CSV

**Files:** Modify `src/lib/csv.ts` (`COLUMNS` + `state`, `town`, `address`, `map_link`; export writes state name in the store's language; import accepts names or codes (EN/MS), unknown state = row problem when country MY, ignored otherwise; a `details` line labelled Location/Lokasi/Alamat goes through `parseOldLocation` into the columns when the row's own location columns are empty), `src/views/admin/import.tsx` (preview shows the place).

- [ ] `location.cjs` section `csv`: export has the four columns filled; import rows: "Pulau Pinang"/"Georgetown" → png; "Atlantis" → row problem; details "Lokasi: No 5, Jalan X, 15000 Kota Bharu, Kelantan" → kel/Kota Bharu/address, and no "Lokasi" specification. Expected FAIL, then PASS. Commit.

### Task 6: Property's old location, once

**Files:** Modify `src/lib/kinds.ts` (remove the property `location` field), `src/lib/listings.ts` (`LISTINGS_VERSION` '1.11.0'; in `refreshListings`, before `conform`, a row whose `attrs.location` is set and whose town/state are empty gets `parseOldLocation` into the columns and `place_text`; `location` is removed from attrs in the same update).

- [ ] `location.cjs` section `upgrade`: insert property listings with `attrs.location` of the four shapes and an old listings version; `POST /api/hub/daily` (or an admin page load) runs the refresh → columns as parsed, `attrs` has no `location`, specs have no "Location"; a listing that already had a town keeps it and only loses `attrs.location`; running again changes nothing. Expected FAIL, then PASS. Commit.

### Task 7: Guide, Malay, release 1.11.0

**Files:** `src/lib/guide.ts` (listings article: a Location paragraph), `src/lib/i18n-ms.json`, `README.md` (Features + a Location section), `CHANGELOG.md` 1.11.0, `package.json`, `src/views/site/layout.tsx` (ASSET_VERSION), `public/sw.js`.

- [ ] Malay for every new text; `npm run i18n:check` 100% then `--write`. Fresh runs: `npx tsc --noEmit`, `node --test --experimental-strip-types scripts/location.test.mjs`, `scripts/location.cjs`, `screenshots.cjs`, `team.cjs`, `reviews.cjs`, `provision.cjs`, `node --test scripts/release.test.mjs`. Expected: all pass.
- [ ] Commit; whole-branch review; merge into main and push; release 1.11.0 to the hub (build, upload, roll out: demo first) and merge into `store/nazz` and deploy by hand; live checks on both.

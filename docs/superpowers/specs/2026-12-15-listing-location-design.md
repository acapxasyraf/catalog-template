# Listing location: design

Date: 2026-12-15. Status: approach approved in conversation ("do location next", after the sketch:
state, town, optional exact address or map pin, defaulting to the store's address, with a filter and
search-engine data). Template version: 1.11.0.

## Intent

Buyers want to know where an item is before they message: a car in Kota Bharu is a different trip
from one in Johor Bahru, and a property listing without a place is useless. Owners with one shop
should not have to do anything; owners with several branches, agents with properties around a state,
and rental or service businesses need a place per listing. The coming AI assistant (MCP) will also
read and set it.

## Goals

1. Every listing can say where it is: state, town, and optionally a street address and a map link.
2. A listing with no location of its own shows the store's location (from Search & AI: city and
   state), so single-shop owners do nothing.
3. Buyers see the place on the listing page ("📍 Kota Bharu, Kelantan · Open in Maps") and on cards
   (town only), can filter by state and town, and find listings by typing a town.
4. Search engines and AI assistants get the place in structured data, Markdown pages and llms.txt.
5. Owners set it on the listing form, in bulk, and through CSV import and export.
6. Everything in English and Malay.

## Non-goals

- A map of all listings, distance search ("within 20 km"), or geocoding addresses into coordinates.
- Branches as their own records (with hours, phone, salespeople). Towns already used are suggested
  instead, which covers a few branches.
- Locations outside Malaysia in the state list (the field also takes free text for other countries;
  see below).

## Anti-goals

- A store with one shop gets a location filter or a "📍" on every card that just repeats its own
  address.
- An exact address is shown when the owner meant only the town (privacy for property owners).
- Existing property listings lose the location they already have.

## Approaches

1. **Location columns on the listing** (picked): `state`, `town`, `address`, `map_url` on `products`.
   Indexed, filterable store-wide, easy for CSV, bulk edits and the assistant.
2. **A location field in every listing type's details** (`attrs`, like property's `location` today).
   Reuses the details form and per-type filters, but details filters only appear inside a category of
   one type, and location is needed store-wide, on cards and in structured data. Rejected.
3. **Branches**: the owner defines places once, each listing picks one. Neat for multi-branch dealers,
   wrong for property (every listing is its own place). Rejected for now; suggestions of towns already
   used give most of the benefit.

## The design

### Data

- `products.state` (a code from a fixed list: the 13 states and 3 federal territories of Malaysia,
  or empty), `products.town` (free text, up to 60 characters), `products.address` (optional street
  address, up to 200), `products.map_url` (optional link, `https://` only, up to 500). Index on
  `(published, state, town)`.
- States are stored as codes (`kel`, `jhr`, `kul`…) with English and Malay names, so "Pulau Pinang"
  and "Penang" are the same filter value.
- Migration of property listings: `attrs.location` is copied into `town`; when its last part names a
  state ("Kota Bharu, Kelantan"), that becomes `state` and is removed from the town. The `location`
  field is then dropped from the property type's details (data kept in `attrs` for safety, not shown).
  Services keep their "Area covered" detail (a different meaning).

### What buyers see

- **Listing page**: under the price, "📍 {town}, {state}" with **Open in Maps** (the map link if
  set, else a Google Maps search for address, town and state). The street address shows only when
  the owner filled it in.
- **Cards**: the town, small, only when the store's listings are in more than one town.
- **Filters** (listing pages, all categories): **State**, then **Town** within the chosen state, with
  counts, shown only when published listings are in at least two different places. Choices are part
  of the address (`?state=kel&town=Kota+Bharu`) and kept by pagination, like other filters.
- **Search**: town and state names are added to the search index, so "kereta kota bharu" works.
- A listing without its own place uses the store's city and state (if set) everywhere above.

### Owner

- **Listing form**: a **Location** box: State (select, with "Same as the store" first, showing the
  store's place), Town (with suggestions of towns already used), Street address (optional, "only
  shown if you fill it in"), Map link (optional).
- **Bulk edit** on Products: "Set location" for the selected listings (state and town).
- **CSV**: columns `state` (name or code, English or Malay), `town`, `address`, `map_link`; import
  shows unknown states as row problems.
- Salespeople with editing allowed can set it like any other field.
- Guide: a short section in the listings article.

### Search engines and AI assistants

- Product and Car structured data: `offers.availableAtOrFrom` with a `Place` and `PostalAddress`
  (address only if filled in). Property listings: `address` on the listing.
- Markdown listing pages and llms.txt: a "Location" line.
- The hub's status is unchanged.

## Left to the builder

- The exact state codes and names, the Google Maps search URL form, index details, how town
  suggestions are fetched, CSS.
- Whether "more than one place" is computed per request or cached with the other filter counts.

## Open items

None.

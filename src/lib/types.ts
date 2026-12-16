import type { Features, Member } from './team';
import type { ReviewSettings } from './reviews';
import { msg, type Lang, type Ui } from './i18n';
import type { UsageSnapshot } from './usage';
import { DEFAULT_APPEARANCE, type Appearance } from './appearance';
import { DEFAULT_WORDING, DEFAULT_WORDING_MS, type Availability } from './wording';

export type Env = {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  PAGE_SIZE: string;
  /** One-time secret required to create the first admin account on a deployed site. */
  SETUP_TOKEN?: string;
  /** The store's own domain (set by scripts/deploy.mjs from CUSTOM_DOMAIN). workers.dev requests redirect here. */
  PUBLIC_HOST?: string;
  /** Optional, for account-wide free-tier usage: the Cloudflare account id and a token with Account Analytics: Read. */
  CF_ACCOUNT_ID?: string;
  CF_ANALYTICS_TOKEN?: string;
  /** The hub that watches this store (template 1.5): its address, and this store's own key, shared with the hub. */
  HUB_URL?: string;
  HUB_SECRET?: string;
  /** AI assistant (template 1.12): the OAuth library's storage (sign-ins, tokens, connected apps). */
  OAUTH_KV?: KVNamespace;
  /** Set by the OAuth library on requests it passes on (see src/lib/assistant.ts). */
  OAUTH_PROVIDER?: import('@cloudflare/workers-oauth-provider').OAuthHelpers;
};

/** A hosted store's plan (template 1.13). "managed": looked after by hand, no billing (stores before self-serve). */
export type PlanState = { state: 'managed' | 'trial' | 'active'; plan: 'basic' | 'pro' | null; trialEnds: string | null; paidUntil: string | null };
export const PLAN_STATES = ['managed', 'trial', 'active'] as const;

export type ContactMethod = 'whatsapp' | 'call' | 'sms' | 'email';

export type Settings = {
  storeName: string;
  tagline: string;
  heroTitle: string;
  heroText: string;
  about: string;
  ownerName: string;
  ownerRole: string;
  since: string;
  address: string;
  hours: string;
  mapUrl: string;
  phone: string;
  whatsapp: string;
  email: string;
  contactMethods: Record<ContactMethod, boolean>;
  messageTemplate: string;
  socials: { instagram: string; facebook: string; tiktok: string; website: string };
  themeColor: string;
  currency: string;
  locale: string;
  /** Calling code added to local numbers that start with 0, e.g. 60 for Malaysia. */
  countryCode: string;
  logoKey: string;
  icon192Key: string;
  icon512Key: string;
  /** What the store calls one item and several ("car" / "cars"). */
  itemSingular: string;
  itemPlural: string;
  /** Labels for each availability state ("Ready stock", "Sold"…). */
  availabilityLabels: Record<Availability, string>;
  /** The same in Malay ("kereta", "Telah dijual"…). */
  itemSingularMs: string;
  itemPluralMs: string;
  availabilityLabelsMs: Record<Availability, string>;
  /** Main language of the store: its pages have no language prefix. */
  language: Lang;
  /** Offer the other language too, at /ms/… or /en/…, with a switch in the header. */
  languageSwitch: boolean;
  /** Language of the admin area. */
  adminLanguage: Lang;
  /** Store texts in the second language; empty ones fall back to the main language. */
  secondary: { tagline: string; heroTitle: string; heroText: string; about: string; messageTemplate: string; faq: string };
  /** Stamp new photo uploads with the logo or store name. */
  watermark: { enabled: boolean; mode: 'logo' | 'text'; position: 'br' | 'bl' | 'tr' | 'tl' | 'c'; text: string };
  /** Refuse new uploads when Cloudflare's free allowance is nearly used up. */
  usageGuard: boolean;
  /** Lets the hub sign in to this admin to help (the owner sees each visit in Account → Activity). */
  supportAccess: boolean;
  /** Fonts, shapes, background, listing layout and home page sections. */
  appearance: Appearance;
  /** The listing type used when neither the listing nor its category has one (template 1.7). */
  defaultKind: string;
  /** Business details, opening hours, questions and AI settings for search engines (template 1.7). */
  seo: Seo;
  /** The seller's own wording for site texts, per language: English text (the key) → their version. */
  texts: Partial<Record<Lang, Record<string, string>>>;
  /** Features the hub switched on for this store (template 1.8). Saved separately, only by the hub. */
  features: Features;
  /** The owner's choices for reviews (template 1.9). Saved separately, on the Reviews page. */
  reviews: ReviewSettings;
  /** The store's plan, as the hub set it (template 1.13, self-serve). Saved separately, only by the hub. */
  plan: PlanState;
  /** Per-request language context. Never saved. */
  ui?: Ui;
  /** Admin pages only: latest free-tier check and new-enquiry count. Never saved. */
  admin?: { usage: UsageSnapshot | null; unread: number; support: string; hub: boolean; tour: { index: number; mandatory: boolean } | null; team: boolean; assistant: boolean; sales?: Member; reviews: boolean; reviewsUnseen: number; reviewsAsk: boolean };
};

export const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] as const;
export type Day = (typeof DAYS)[number];

export type Seo = {
  /** schema.org business type (AutoDealer, ElectronicsStore…); empty: from the usual listing type. */
  businessType: string;
  /** ISO country code, e.g. MY. */
  country: string;
  street: string;
  city: string;
  region: string;
  postcode: string;
  /** Map position, as typed (decimal degrees). */
  lat: string;
  lng: string;
  /** Where the store sells or works, e.g. "Kelantan and Terengganu". */
  areaServed: string;
  /** Each day: "09:00-18:00", "closed", or "" (not given). */
  hours: Record<Day, string>;
  distanceUnit: 'km' | 'mi';
  areaUnit: 'sqft' | 'm2';
  /** AI crawlers in robots.txt: all, only those that answer people's questions (not training), or none. */
  ai: 'all' | 'search' | 'none';
  /** Tell Bing and others about changed listings straight away (IndexNow). */
  indexNow: boolean;
  indexNowKey: string;
  /** Site verification codes from Google Search Console and Bing Webmaster Tools. */
  google: string;
  bing: string;
  /** Questions customers often ask, in the main language: blocks of "question line, answer lines". */
  faq: string;
};

export const DEFAULT_SEO: Seo = {
  businessType: '', country: 'MY', street: '', city: '', region: '', postcode: '', lat: '', lng: '', areaServed: '',
  hours: { mo: '', tu: '', we: '', th: '', fr: '', sa: '', su: '' },
  distanceUnit: 'km', areaUnit: 'sqft', ai: 'all', indexNow: true, indexNowKey: '', google: '', bing: '', faq: '',
};

export const DEFAULT_SETTINGS: Settings = {
  storeName: 'Your Store',
  tagline: msg('Products you can ask us about directly'),
  heroTitle: '',
  heroText: '',
  about: '',
  ownerName: '',
  ownerRole: '',
  since: '',
  address: '',
  hours: '',
  mapUrl: '',
  phone: '',
  whatsapp: '',
  email: '',
  contactMethods: { whatsapp: true, call: true, sms: false, email: true },
  messageTemplate: msg("Hi {store}, I'm interested in {product} ({price}). {link}"),
  socials: { instagram: '', facebook: '', tiktok: '', website: '' },
  themeColor: '#2E6A57',
  currency: 'MYR',
  locale: 'en-MY',
  countryCode: '60',
  logoKey: '',
  icon192Key: '',
  icon512Key: '',
  itemSingular: DEFAULT_WORDING.itemSingular,
  itemPlural: DEFAULT_WORDING.itemPlural,
  availabilityLabels: { ...DEFAULT_WORDING.availabilityLabels },
  itemSingularMs: DEFAULT_WORDING_MS.itemSingular,
  itemPluralMs: DEFAULT_WORDING_MS.itemPlural,
  availabilityLabelsMs: { ...DEFAULT_WORDING_MS.availabilityLabels },
  language: 'en',
  languageSwitch: true,
  adminLanguage: 'en',
  secondary: { tagline: '', heroTitle: '', heroText: '', about: '', messageTemplate: '', faq: '' },
  watermark: { enabled: false, mode: 'text', position: 'br', text: '' },
  usageGuard: true,
  supportAccess: true,
  features: { team: { on: false, max: null }, reviews: { on: false, max: null }, assistant: { on: false, max: null } },
  plan: { state: 'managed', plan: null, trialEnds: null, paidUntil: null },
  reviews: { show: true, auto: false, average: true, open: false },
  appearance: DEFAULT_APPEARANCE,
  defaultKind: 'general',
  seo: DEFAULT_SEO,
  texts: {},
};

export type Category = { id: number; name: string; slug: string; sort: number; kind: string; description: string; count?: number };

export type ProductRow = {
  id: number;
  slug: string;
  title: string;
  summary: string;
  description: string;
  price_cents: number | null;
  compare_cents: number | null;
  price_min_cents: number | null;
  price_max_cents: number | null;
  option1_name: string;
  option2_name: string;
  category_id: number | null;
  category_name?: string | null;
  category_slug?: string | null;
  /** The category's listing type ('' = the store's usual type). */
  category_kind?: string | null;
  /** This listing's own type ('' = its category's). */
  kind: string;
  /** Where it is (template 1.11): state code, town, street address, map link; empty = the store's place. */
  state: string;
  town: string;
  address: string;
  map_url: string;
  /** Detail fields of its type, JSON { key: text }. */
  attrs: string;
  /** Questions and answers, JSON [[question, answer], ...]. */
  faqs: string;
  /** Filter values in one standard wording, JSON { key: value } (set by refreshListings). */
  facets?: string;
  sku: string;
  /** Owner-only (template 1.8): lowest price and private note; never on the public site. */
  lowest_cents?: number | null;
  private_note?: string;
  /** Team member who added the listing; theirs start hidden. */
  added_by?: number | null;
  availability: string;
  featured: number;
  published: number;
  specs: string;
  created_at: string;
  updated_at: string;
  image_key?: string | null;
  enquiry_count?: number;
};

export type ProductImage = { id: number; product_id: number; key: string; alt: string; sort: number; source_url?: string };

export type Variant = {
  id: number;
  product_id: number;
  option1: string;
  option2: string;
  price_cents: number | null;
  compare_cents: number | null;
  sku: string;
  availability: string;
  image_id: number | null;
  sort: number;
};

export const CONTACT_METHODS = ['whatsapp', 'call', 'sms', 'email'] as const;

/** support is the hub user's email when the hub signed in, empty for the owner. */
export type AdminUser = { id: number; email: string; support: string; guideDoneAt: string | null; guideStep: number | null; role: 'owner' | 'sales'; member?: Member };
export type AppEnv = { Bindings: Env; Variables: { settings: Settings; user: AdminUser; viewedProduct?: number } };

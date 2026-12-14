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
};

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
  secondary: { tagline: string; heroTitle: string; heroText: string; about: string; messageTemplate: string };
  /** Stamp new photo uploads with the logo or store name. */
  watermark: { enabled: boolean; mode: 'logo' | 'text'; position: 'br' | 'bl' | 'tr' | 'tl' | 'c'; text: string };
  /** Refuse new uploads when Cloudflare's free allowance is nearly used up. */
  usageGuard: boolean;
  /** Lets the hub sign in to this admin to help (the owner sees each visit in Account → Activity). */
  supportAccess: boolean;
  /** Fonts, shapes, background, listing layout and home page sections. */
  appearance: Appearance;
  /** The seller's own wording for site texts, per language: English text (the key) → their version. */
  texts: Partial<Record<Lang, Record<string, string>>>;
  /** Per-request language context. Never saved. */
  ui?: Ui;
  /** Admin pages only: latest free-tier check and new-enquiry count. Never saved. */
  admin?: { usage: UsageSnapshot | null; unread: number; support: string; hub: boolean; tour: { index: number; mandatory: boolean } | null };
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
  secondary: { tagline: '', heroTitle: '', heroText: '', about: '', messageTemplate: '' },
  watermark: { enabled: false, mode: 'text', position: 'br', text: '' },
  usageGuard: true,
  supportAccess: true,
  appearance: DEFAULT_APPEARANCE,
  texts: {},
};

export type Category = { id: number; name: string; slug: string; sort: number; count?: number };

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
  sku: string;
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
export type AdminUser = { id: number; email: string; support: string; guideDoneAt: string | null; guideStep: number | null };
export type AppEnv = { Bindings: Env; Variables: { settings: Settings; user: AdminUser; viewedProduct?: number } };
